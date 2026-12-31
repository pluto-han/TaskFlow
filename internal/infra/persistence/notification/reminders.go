package infranotification

import (
	"context"
	"github.com/jackc/pgx/v5"
	app "github.com/pluto-han/taskflow/internal/application/notification"
	g "github.com/pluto-han/taskflow/internal/domain/graph"
	"time"
)

const blockedTask = `EXISTS(SELECT FROM task_dependencies dep JOIN workspace_tasks parent
 ON parent.id=dep.before_id AND parent.owner_id=dep.owner_id
 WHERE dep.owner_id=w.owner_id AND dep.after_id=w.id AND parent.status='open')`

func SyncReminders(ctx context.Context, tx pgx.Tx, user string, before, after g.Board, rebuild bool) error {
	ids := map[string]bool{}
	for _, part := range []g.Board{before, after} {
		for id, t := range part.Tasks {
			if t.Reminder != nil {
				ids[id] = true
			}
		}
	}
	for id, old := range before.Tasks {
		if next, ok := after.Tasks[id]; ok && next.Closed() == old.Closed() {
			continue
		}
		rows, err := tx.Query(ctx, `SELECT w.id::text FROM task_dependencies dep JOIN workspace_tasks w ON w.id=dep.after_id WHERE dep.owner_id=$1 AND dep.before_id=$2 AND w.reminder IS NOT NULL`, user, id)
		if err != nil {
			return err
		}
		children, err := pgx.CollectRows(rows, pgx.RowTo[string])
		if err != nil {
			return err
		}
		for _, child := range children {
			ids[child] = true
		}
	}
	if rebuild {
		rows, err := tx.Query(ctx, `SELECT id::text FROM workspace_tasks WHERE reminder IS NOT NULL AND
 (owner_id=$1 OR id IN (SELECT task_id FROM task_assignees WHERE user_id=$1))`, user)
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
		if err := SyncTaskRecipients(ctx, tx, id); err != nil {
			return err
		}
	}
	return nil
}

// Include previous recipients so reassignment and deletion cancel pending jobs.
func SyncTaskRecipients(ctx context.Context, tx pgx.Tx, id string) error {
	rows, err := tx.Query(ctx, `SELECT owner_id::text FROM workspace_tasks WHERE id=$1
 UNION SELECT user_id::text FROM task_assignees WHERE task_id=$1
 UNION SELECT owner_id::text FROM workspace_notification_outbox WHERE task_id=$1 AND status IN ('pending','retrying','leased') ORDER BY 1`, id)
	if err != nil {
		return err
	}
	recipients, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		return err
	}
	for _, u := range recipients {
		if err = syncReminder(ctx, tx, u, id); err != nil {
			return err
		}
	}
	return nil
}

// An unassigned reminder defaults to the owner, otherwise only assignees receive it.
func reminderRecipient(user string) string {
	return `(EXISTS(SELECT FROM task_assignees a WHERE a.task_id=w.id AND a.user_id=` + user + `)
 OR (w.owner_id=` + user + ` AND NOT EXISTS(SELECT FROM task_assignees a WHERE a.task_id=w.id)))`
}

func syncReminder(ctx context.Context, tx pgx.Tx, user, id string) error {
	// Lock bindings before writing so a concurrent disconnect cancels these rows too.
	for _, q := range []string{"SELECT 1 FROM discord_bindings WHERE owner_id=$1 FOR SHARE", "SELECT 1 FROM telegram_bindings WHERE owner_id=$1 FOR SHARE"} {
		if _, err := tx.Exec(ctx, q, user); err != nil {
			return err
		}
	}
	cancel := func(keep *time.Time) error {
		_, err := tx.Exec(ctx, `UPDATE workspace_notification_outbox SET status='canceled',lease_token=NULL,lease_until=NULL,updated_at=now()
 WHERE owner_id=$1 AND task_id=$2 AND status IN ('pending','retrying','leased') AND fire_at IS DISTINCT FROM $3::timestamptz`, user, id, keep)
		return err
	}
	var title, due, zone, priority string
	var blocked bool
	var rules *app.Rules
	var reminder g.Reminder
	err := tx.QueryRow(ctx, `SELECT w.title,w.due,w.reminder,coalesce(p.timezone,'UTC'),w.priority,p.prefs->'notifications',`+blockedTask+` FROM workspace_tasks w LEFT JOIN user_prefs p ON p.user_id=$1
 WHERE `+reminderRecipient("$1")+` AND w.id=$2 AND w.reminder IS NOT NULL AND w.status='open' AND NOT w.paused AND NOT w.archived`, user, id).Scan(&title, &due, &reminder, &zone, &priority, &rules, &blocked)
	if err == pgx.ErrNoRows {
		return cancel(nil)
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
	if rules == nil {
		defaults := app.Defaults()
		rules = &defaults
	}
	if !rules.Allows(priority, blocked) {
		return cancel(nil)
	}
	lead := rules.DefaultLeadMinutes
	if reminder.LeadMinutes != nil {
		lead = *reminder.LeadMinutes
	}
	fire := deadline.Add(-time.Duration(lead) * time.Minute)
	next, ok := rules.QuietHours.Next(fire)
	if !ok {
		return cancel(nil)
	}
	if err = cancel(&fire); err != nil {
		return err
	}
	// Preserve the lease and retry budget when only task metadata changed.
	_, err = tx.Exec(ctx, `UPDATE workspace_notification_outbox SET title=$3,scheduled_due=$4,
 next_attempt_at=CASE WHEN status='pending' THEN $5 ELSE greatest(next_attempt_at,$5) END
 WHERE owner_id=$1 AND task_id=$2 AND status IN ('pending','retrying','leased')`, user, id, title, due, next)
	if err != nil {
		return err
	}
	_, err = tx.Exec(ctx, `INSERT INTO workspace_notification_outbox(owner_id,task_id,scheduled_due,title,fire_at,next_attempt_at,expires_at,channel)
 SELECT $1,$2,$3,$4,$5,$7,$6,c.channel FROM (
 SELECT 'discord' AS channel FROM discord_bindings WHERE owner_id=$1 AND enabled AND channel_id IS NOT NULL
 UNION ALL SELECT 'telegram' FROM telegram_bindings WHERE owner_id=$1 AND enabled AND chat_id IS NOT NULL) c
 WHERE $6::timestamptz>now() AND NOT EXISTS(SELECT 1 FROM workspace_notification_outbox o WHERE o.owner_id=$1 AND o.task_id=$2 AND o.channel=c.channel AND o.fire_at=$5 AND o.status IN ('pending','retrying','leased','sent','failed'))`, user, id, due, title, fire, deadline.Add(24*time.Hour), next)
	return err
}
