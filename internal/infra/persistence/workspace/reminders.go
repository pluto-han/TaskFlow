package infraworkspace

import (
	"context"
	"github.com/jackc/pgx/v5"
	g "github.com/pluto-han/taskflow/internal/domain/graph"
	"time"
)

func syncReminders(ctx context.Context, tx pgx.Tx, user string, before, after g.Board) error {
	ids := map[string]bool{}
	for _, part := range []g.Board{before, after} {
		for id, t := range part.Tasks {
			if t.Reminder != nil {
				ids[id] = true
			}
		}
	}
	if after.Timezone != "" {
		rows, err := tx.Query(ctx, "SELECT id::text FROM workspace_tasks WHERE owner_id=$1 AND reminder IS NOT NULL", user)
		if err != nil {
			return err
		}
		all, err := pgx.CollectRows(rows, pgx.RowTo[string])
		if err != nil {
			return err
		}
		for _, id := range all {
			ids[id] = true
		}
	}
	for id := range ids {
		if err := syncReminder(ctx, tx, user, id); err != nil {
			return err
		}
	}
	return nil
}
func syncReminder(ctx context.Context, tx pgx.Tx, user, id string) error {
	// Lock bindings before writing so a concurrent disconnect cancels these rows too.
	for _, q := range []string{"SELECT 1 FROM discord_bindings WHERE owner_id=$1 FOR SHARE", "SELECT 1 FROM telegram_bindings WHERE owner_id=$1 FOR SHARE"} {
		if _, err := tx.Exec(ctx, q, user); err != nil {
			return err
		}
	}
	_, err := tx.Exec(ctx, `UPDATE workspace_notification_outbox SET status='canceled',lease_token=NULL,lease_until=NULL,updated_at=now()
 WHERE owner_id=$1 AND task_id=$2 AND status IN ('pending','retrying','leased')`, user, id)
	if err != nil {
		return err
	}
	var title, due, zone string
	var reminder g.Reminder
	err = tx.QueryRow(ctx, `SELECT t.title,t.due,t.reminder,coalesce(p.timezone,'UTC') FROM workspace_tasks t LEFT JOIN user_prefs p ON p.user_id=t.owner_id
 WHERE t.owner_id=$1 AND t.id=$2 AND t.reminder IS NOT NULL AND t.status='open' AND NOT t.paused AND NOT t.archived`, user, id).Scan(&title, &due, &reminder, &zone)
	if err == pgx.ErrNoRows {
		return nil
	}
	if err != nil {
		return err
	}
	loc, err := time.LoadLocation(zone)
	if err != nil {
		return err
	}
	stamp := due
	if len(stamp) == 10 {
		stamp += "T23:59"
	}
	deadline, err := time.ParseInLocation("2006-01-02T15:04", stamp, loc)
	if err != nil {
		return err
	}
	lead := 15
	if reminder.LeadMinutes != nil {
		lead = *reminder.LeadMinutes
	}
	fire := deadline.Add(-time.Duration(lead) * time.Minute)
	_, err = tx.Exec(ctx, `INSERT INTO workspace_notification_outbox(owner_id,task_id,scheduled_due,title,fire_at,next_attempt_at,expires_at,channel)
 SELECT $1,$2,$3,$4,$5,$5,$6,c.channel FROM (
 SELECT 'discord' AS channel FROM discord_bindings WHERE owner_id=$1 AND enabled AND channel_id IS NOT NULL
 UNION ALL SELECT 'telegram' FROM telegram_bindings WHERE owner_id=$1 AND enabled AND chat_id IS NOT NULL) c
 WHERE $6::timestamptz>now() AND NOT EXISTS(SELECT 1 FROM workspace_notification_outbox o WHERE o.owner_id=$1 AND o.task_id=$2 AND o.channel=c.channel AND o.fire_at=$5 AND o.status='sent')`, user, id, due, title, fire, deadline.Add(24*time.Hour))
	return err
}
