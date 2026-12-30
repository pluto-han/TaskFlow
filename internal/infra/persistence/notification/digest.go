package infranotification

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	app "github.com/pluto-han/taskflow/internal/application/notification"
)

type digestUser struct {
	Owner string
	Zone  string
	Rules app.Rules
}

func (s *Repository) ScheduleDigests(ctx context.Context, now time.Time) error {
	rows, err := s.pool.Query(ctx, `SELECT user_id::text,timezone,prefs->'notifications' FROM user_prefs
 WHERE prefs #>> '{notifications,morning_digest,enabled}'='true'`)
	if err != nil {
		return err
	}
	users, err := pgx.CollectRows(rows, pgx.RowToStructByPos[digestUser])
	if err != nil {
		return err
	}
	var failures error
	for _, u := range users {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if err := s.scheduleDigest(ctx, u, now); err != nil {
			failures = errors.Join(failures, err)
		}
	}
	return failures
}

func (s *Repository) scheduleDigest(ctx context.Context, u digestUser, now time.Time) error {
	loc, err := time.LoadLocation(u.Zone)
	if err != nil {
		return err
	}
	local := now.In(loc)
	if local.Format("15:04") < u.Rules.MorningDigest.Time {
		return nil
	}
	date := local.Format(time.DateOnly)
	next, ok := u.Rules.QuietHours.Next(local)
	if !ok || next.Format(time.DateOnly) != date {
		return nil
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer rollback(tx)
	// Lock the same binding rows as disconnect and recheck selection before enqueueing.
	rows, err := tx.Query(ctx, `WITH discord AS (
 SELECT 'discord' AS channel FROM discord_bindings WHERE owner_id=$1 AND enabled AND channel_id IS NOT NULL AND $4 FOR SHARE
 ),telegram AS (
 SELECT 'telegram' AS channel FROM telegram_bindings WHERE owner_id=$1 AND enabled AND chat_id IS NOT NULL AND $5 FOR SHARE
 )
 SELECT channel FROM (SELECT * FROM discord UNION ALL SELECT * FROM telegram) active
 WHERE channel=ANY($3::text[]) AND NOT EXISTS(SELECT FROM morning_digest_runs r WHERE r.owner_id=$1 AND r.local_date=$2 AND r.channel=active.channel)`, u.Owner, date, u.Rules.MorningDigest.Channels, s.credential != "", s.telegram != "")
	if err != nil {
		return err
	}
	channels, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil || len(channels) == 0 {
		return err
	}
	var ready, overdue int
	err = tx.QueryRow(ctx, `WITH RECURSIVE archived AS (
 SELECT id FROM folders WHERE owner_id=$1 AND archived
 UNION SELECT f.id FROM folders f JOIN archived a ON f.parent_id=a.id WHERE f.owner_id=$1
 ), tasks AS (
 SELECT (w.due<>'' AND CASE WHEN length(w.due)=10 THEN w.due<$2 ELSE w.due<$3 END) AS overdue,
 (w.start_date<=$2 AND NOT `+blockedTask+`) AS ready
 FROM workspace_tasks w WHERE w.owner_id=$1 AND w.status='open' AND NOT w.paused AND NOT w.archived
 AND NOT EXISTS(SELECT FROM archived a WHERE a.id=w.folder_id))
 SELECT count(*) FILTER(WHERE ready AND NOT overdue),count(*) FILTER(WHERE overdue) FROM tasks`, u.Owner, date, local.Format("2006-01-02T15:04")).Scan(&ready, &overdue)
	if err != nil || ready+overdue == 0 {
		return err
	}
	expires := time.Date(local.Year(), local.Month(), local.Day()+1, 0, 0, 0, 0, loc)
	body := fmt.Sprintf("%d ready · %d overdue", ready, overdue)
	for _, channel := range channels {
		_, err = tx.Exec(ctx, `WITH won AS (
 INSERT INTO morning_digest_runs(owner_id,local_date,channel) VALUES($1,$2,$3)
 ON CONFLICT DO NOTHING RETURNING owner_id,channel)
 INSERT INTO workspace_notification_outbox(owner_id,channel,title,body,fire_at,next_attempt_at,expires_at)
 SELECT owner_id,channel,'Morning digest',$4,$5,$6,$7 FROM won`, u.Owner, date, channel, body, now, next, expires)
		if err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}
