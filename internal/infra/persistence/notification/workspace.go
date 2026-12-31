package infranotification

import (
	"context"
	"errors"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	app "github.com/pluto-han/taskflow/internal/application/notification"
	"slices"
	"time"
)

func NewMulti(pool *pgxpool.Pool, senders app.Dispatcher) *Repository {
	r := New(pool, "")
	r.multi = true
	if s := senders["discord"]; s != nil {
		r.credential = s.CredentialFingerprint()
	}
	if s := senders["telegram"]; s != nil {
		r.telegram = s.CredentialFingerprint()
	}
	return r
}

const bindings = ` LEFT JOIN discord_bindings d ON o.channel='discord' AND d.owner_id=o.owner_id AND d.enabled
 LEFT JOIN telegram_bindings t ON o.channel='telegram' AND t.owner_id=o.owner_id AND t.enabled `
const cooling = `EXISTS(SELECT FROM notification_cooldowns cd WHERE cd.until_at>now() AND
 ((o.channel='discord' AND cd.scope IN ('global','channel:'||d.channel_id,'credential:'||$2,'discord:global','discord:channel:'||d.channel_id,'discord:credential:'||$2))
 OR (o.channel='telegram' AND cd.scope IN ('telegram:chat:'||t.chat_id,'telegram:credential:'||$3))))`

func (s *Repository) claimWorkspace(ctx context.Context, token string) (*app.Claim, error) {
	_, err := s.pool.Exec(ctx, `WITH stale AS (SELECT id FROM workspace_notification_outbox
 WHERE (status IN ('pending','retrying') OR (status='leased' AND lease_until<=now())) AND (expires_at<=now() OR attempts>=8)
 LIMIT 100 FOR UPDATE SKIP LOCKED)
 UPDATE workspace_notification_outbox o SET status=CASE WHEN expires_at<=now() THEN 'expired' ELSE 'failed' END,lease_token=NULL,lease_until=NULL,updated_at=now() FROM stale WHERE o.id=stale.id`)
	if err != nil {
		return nil, err
	}
	c := app.Claim{Workspace: true, Token: token}
	err = s.pool.QueryRow(ctx, `WITH candidate AS (
 SELECT o.id,o.status='leased' AS reclaimed,coalesce(d.channel_id,t.chat_id,'') AS target,coalesce(d.discord_user_id,'') AS mention
 FROM workspace_notification_outbox o `+bindings+`
 WHERE (o.status IN ('pending','retrying') OR (o.status='leased' AND o.lease_until<=now()))
 AND o.next_attempt_at<=now() AND o.expires_at>now() AND o.attempts<8
 AND ((o.channel='discord' AND $2<>'') OR (o.channel='telegram' AND $3<>''))
 AND NOT `+cooling+`
 ORDER BY o.next_attempt_at,o.id LIMIT 1 FOR UPDATE OF o SKIP LOCKED)
 UPDATE workspace_notification_outbox o SET status='leased',lease_token=$1,lease_until=now()+interval '30 seconds',attempts=attempts+1,updated_at=now()
 FROM candidate c WHERE c.id=o.id RETURNING o.id::text,coalesce(o.task_id::text,''),o.title,o.body,o.channel,o.attempts,c.reclaimed,c.target,c.mention`, token, s.credential, s.telegram).Scan(&c.ID, &c.TaskID, &c.Title, &c.Body, &c.ChannelType, &c.Attempts, &c.Reclaimed, &c.Channel, &c.MentionUser)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	return &c, err
}

func (s *Repository) preflightWorkspace(ctx context.Context, c *app.Claim) (bool, error) {
	var valid, cooled bool
	var rules *app.Rules
	var priority, zone string
	var blocked bool
	err := s.pool.QueryRow(ctx, `SELECT coalesce(d.channel_id,t.chat_id,'')<>'' AND coalesce(d.channel_id,t.chat_id,'')=$5 AND o.expires_at>now()
 AND (o.task_id IS NULL OR (w.id IS NOT NULL AND w.status='open' AND NOT w.paused AND NOT w.archived AND w.reminder IS NOT NULL AND w.due=o.scheduled_due)),
 `+cooling+`,p.prefs->'notifications',coalesce(p.timezone,'UTC'),coalesce(w.priority,''),`+blockedTask+`
 FROM workspace_notification_outbox o `+bindings+`
 LEFT JOIN workspace_tasks w ON w.id=o.task_id AND `+reminderRecipient("o.owner_id")+`
 LEFT JOIN user_prefs p ON p.user_id=o.owner_id
 WHERE o.id=$1 AND o.lease_token=$4 AND o.status='leased' AND o.lease_until>now()`, c.ID, s.credential, s.telegram, c.Token, c.Channel).Scan(&valid, &cooled, &rules, &zone, &priority, &blocked)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	now := time.Now()
	next := now
	if valid && rules != nil {
		loc, err := time.LoadLocation(zone)
		if err != nil {
			return false, err
		}
		next, valid = rules.QuietHours.Next(now.In(loc))
		if c.TaskID != "" {
			valid = valid && rules.Allows(priority, blocked)
		} else {
			valid = valid && rules.MorningDigest.Enabled && slices.Contains(rules.MorningDigest.Channels, c.ChannelType)
		}
	}
	if !valid {
		return false, s.Finish(ctx, c, app.Delivery{Status: "canceled"})
	}
	if cooled || next.After(now) {
		_, err = s.pool.Exec(ctx, `UPDATE workspace_notification_outbox SET status='retrying',next_attempt_at=$3,attempts=attempts-1,lease_token=NULL,lease_until=NULL,updated_at=now() WHERE id=$1 AND lease_token=$2 AND lease_until>now()`, c.ID, c.Token, next)
		return false, err
	}
	return true, nil
}

func (s *Repository) History(ctx context.Context, owner string) ([]app.HistoryEvent, error) {
	rows, err := s.pool.Query(ctx, `SELECT id::text,channel,title,CASE WHEN status IN ('pending','retrying','leased') AND expires_at<=now() THEN 'expired' ELSE status END,attempts,last_error,created_at,updated_at FROM (
 SELECT id,channel,title,status,attempts,last_error,created_at,updated_at,expires_at FROM workspace_notification_outbox WHERE owner_id=$1
 UNION ALL SELECT id,'discord',title,status,attempts,last_error,created_at,updated_at,expires_at FROM notification_outbox WHERE owner_id=$1
 ) events ORDER BY created_at DESC,id DESC LIMIT 50`, owner)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[app.HistoryEvent])
}
