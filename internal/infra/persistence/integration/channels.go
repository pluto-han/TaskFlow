package infraintegration

import (
	"context"
	"errors"
	"github.com/jackc/pgx/v5"
	app "github.com/pluto-han/taskflow/internal/application/integration"
	notification "github.com/pluto-han/taskflow/internal/application/notification"
	account "github.com/pluto-han/taskflow/internal/domain/account"
	domain "github.com/pluto-han/taskflow/internal/domain/integration"
	"time"
)

func (s *Repository) IssueTelegram(ctx context.Context, owner account.UserID, hash []byte) (time.Time, error) {
	var expires time.Time
	err := s.pool.QueryRow(ctx, `INSERT INTO telegram_bindings AS b(owner_id,code_hash,code_expires_at,rate_started_at,rate_count)
 VALUES($1,$2,$3::timestamptz+interval '10 minutes',$3,1)
 ON CONFLICT(owner_id) DO UPDATE SET code_hash=$2,code_expires_at=excluded.code_expires_at,
 rate_started_at=CASE WHEN b.rate_started_at<=$3-interval '1 minute' THEN $3 ELSE b.rate_started_at END,
 rate_count=CASE WHEN b.rate_started_at<=$3-interval '1 minute' THEN 1 ELSE b.rate_count+1 END
 WHERE b.rate_count<3 OR b.rate_started_at<=$3-interval '1 minute' RETURNING code_expires_at`, owner, hash, s.now()).Scan(&expires)
	if errors.Is(err, pgx.ErrNoRows) {
		err = domain.ErrLimited
	}
	return expires, err
}

func (s *Repository) BindTelegram(ctx context.Context, hash []byte, t app.TelegramTarget) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer rollback(tx)
	var owner string
	err = tx.QueryRow(ctx, `SELECT owner_id::text FROM telegram_bindings WHERE code_hash=$1 AND code_expires_at>$2 FOR UPDATE`, hash, s.now()).Scan(&owner)
	if errors.Is(err, pgx.ErrNoRows) {
		return domain.ErrCode
	}
	if err != nil {
		return err
	}
	tag, err := tx.Exec(ctx, `INSERT INTO telegram_updates(update_id,owner_id) VALUES($1,$2) ON CONFLICT DO NOTHING`, t.UpdateID, owner)
	if err != nil || tag.RowsAffected() == 0 {
		return err
	}
	_, err = tx.Exec(ctx, `UPDATE telegram_bindings SET chat_id=$2,username=NULLIF($3,''),first_name=NULLIF($4,''),bound_at=$5,enabled=true,version=version+1,code_hash=NULL,code_expires_at=NULL WHERE owner_id=$1`, owner, t.ChatID, t.Username, t.FirstName, s.now())
	if err != nil {
		return err
	}
	if err = clearPermanent(ctx, tx, "telegram", t.ChatID); err != nil {
		return err
	}
	if err = cancelWorkspace(ctx, tx, owner, "telegram"); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func clearPermanent(ctx context.Context, tx pgx.Tx, channel, target string) error {
	scope := "telegram:chat:" + target
	if channel == "discord" {
		scope = "discord:channel:" + target
	}
	_, err := tx.Exec(ctx, `DELETE FROM notification_cooldowns WHERE (scope=$1 OR ($2='discord' AND scope='channel:'||$3)) AND until_at>=timestamptz '9998-01-01'`, scope, channel, target)
	return err
}
func cancelWorkspace(ctx context.Context, tx pgx.Tx, owner any, channel string) error {
	_, err := tx.Exec(ctx, `UPDATE workspace_notification_outbox SET status='canceled',lease_token=NULL,lease_until=NULL,updated_at=now() WHERE owner_id=$1 AND channel=$2 AND status IN ('pending','retrying','leased')`, owner, channel)
	return err
}

func (s *Repository) ChannelStatus(ctx context.Context, owner account.UserID, channel, credential string) (app.ChannelStatus, error) {
	var r app.ChannelStatus
	err := s.pool.QueryRow(ctx, `SELECT coalesce(b.version,1),coalesce(b.enabled,true),b.chat_id,b.username,b.first_name,b.bound_at,coalesce(b.target,''),coalesce(b.mention,''),
 (SELECT count(*) FROM workspace_notification_outbox WHERE owner_id=$1 AND channel=$2 AND status IN ('pending','retrying','leased') AND expires_at>now())+
 (SELECT count(*) FROM notification_outbox WHERE $2='discord' AND owner_id=$1 AND status IN ('pending','retrying','leased') AND expires_at>now()),
 (SELECT max(until_at) FROM notification_cooldowns WHERE until_at>now() AND
 (scope IN ($2||':global',$2||':credential:'||$3,CASE WHEN $2='discord' THEN 'discord:channel:' ELSE 'telegram:chat:' END||b.target)
 OR ($2='discord' AND scope IN ('global','credential:'||$3,'channel:'||b.target)))),
 coalesce((SELECT last_error FROM (
 SELECT last_error,updated_at,status FROM workspace_notification_outbox WHERE owner_id=$1 AND channel=$2
 UNION ALL SELECT last_error,updated_at,status FROM notification_outbox WHERE owner_id=$1 AND $2='discord'
 ) events WHERE updated_at>=b.bound_at AND status IN ('failed','sent','retrying') ORDER BY updated_at DESC LIMIT 1),'')
 FROM (SELECT 1) seed LEFT JOIN (
 SELECT version,enabled,chat_id,username,first_name,bound_at,chat_id AS target,NULL::text AS mention FROM telegram_bindings WHERE owner_id=$1 AND $2='telegram'
 UNION ALL SELECT version,enabled,NULL,NULL,NULL,bound_at,channel_id,discord_user_id FROM discord_bindings WHERE owner_id=$1 AND $2='discord') b ON true`, owner, channel, credential).Scan(&r.Version, &r.ChannelEnabled, &r.ChatID, &r.Username, &r.FirstName, &r.BoundAt, &r.Target, &r.MentionUser, &r.PendingCount, &r.CooldownUntil, &r.LastError)
	r.Bound = r.Target != ""
	if r.CooldownUntil == nil && (r.LastError == "telegram_blocked" || r.LastError == "telegram_chat_missing" || r.LastError == "discord_permission" || r.LastError == "discord_channel_missing" || r.LastError == "rate_limited") {
		r.LastError = ""
	}
	return r, err
}

// A nil enabled value disconnects Telegram. Discord disconnects retain the legacy path.
func (s *Repository) UpdateChannel(ctx context.Context, owner account.UserID, channel string, version int64, enabled *bool) error {
	if version < 1 {
		return domain.ErrInvalid
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer rollback(tx)
	var target string
	switch {
	case channel == "telegram" && enabled == nil:
		err = tx.QueryRow(ctx, `UPDATE telegram_bindings SET chat_id=NULL,username=NULL,first_name=NULL,bound_at=NULL,code_hash=NULL,code_expires_at=NULL,version=version+1 WHERE owner_id=$1 AND version=$2 RETURNING ''::text`, owner, version).Scan(&target)
	case channel == "telegram":
		err = tx.QueryRow(ctx, `UPDATE telegram_bindings SET enabled=$3,version=version+1 WHERE owner_id=$1 AND version=$2 AND chat_id IS NOT NULL RETURNING chat_id`, owner, version, *enabled).Scan(&target)
	case channel == "discord" && enabled != nil:
		err = tx.QueryRow(ctx, `UPDATE discord_bindings SET enabled=$3,version=version+1 WHERE owner_id=$1 AND version=$2 AND channel_id IS NOT NULL RETURNING channel_id`, owner, version, *enabled).Scan(&target)
	default:
		return domain.ErrInvalid
	}
	if errors.Is(err, pgx.ErrNoRows) {
		return domain.ErrConflict
	}
	if err != nil {
		return err
	}
	if enabled != nil && *enabled {
		err = clearPermanent(ctx, tx, channel, target)
	} else {
		err = cancelWorkspace(ctx, tx, owner, channel)
		if err == nil && channel == "discord" {
			_, err = tx.Exec(ctx, `UPDATE notification_outbox SET status='canceled',lease_token=NULL,lease_until=NULL,updated_at=now() WHERE owner_id=$1 AND status IN ('pending','retrying','leased')`, owner)
		}
	}
	if err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func (s *Repository) ReserveTest(ctx context.Context, owner account.UserID, channel string) error {
	tag, err := s.pool.Exec(ctx, `INSERT INTO notification_cooldowns AS c(scope,until_at) VALUES($1,now()+interval '1 minute')
 ON CONFLICT(scope) DO UPDATE SET until_at=excluded.until_at WHERE c.until_at<=now()`, channel+":test:"+string(owner))
	if err == nil && tag.RowsAffected() == 0 {
		return domain.ErrLimited
	}
	return err
}
func (s *Repository) SaveCooldown(ctx context.Context, d notification.Delivery) error {
	_, err := s.pool.Exec(ctx, `INSERT INTO notification_cooldowns AS c(scope,until_at) VALUES($1,$2)
 ON CONFLICT(scope) DO UPDATE SET until_at=greatest(c.until_at,excluded.until_at)`, d.CooldownScope, d.CooldownUntil)
	return err
}
