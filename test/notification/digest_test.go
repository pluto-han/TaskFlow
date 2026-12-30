package notification_test

import (
	"context"
	app "github.com/pluto-han/taskflow/internal/application/notification"
	"testing"
	"time"
)

func TestMorningDigest(t *testing.T) {
	pool, r := channelFixture(t)
	ctx := context.Background()
	now := time.Now().UTC()
	zone, err := time.LoadLocation("Europe/Berlin")
	if err != nil {
		t.Fatal(err)
	}
	local := now.In(zone)
	run := time.Date(local.Year(), local.Month(), local.Day(), 8, 30, 0, 0, zone)
	rules := app.Defaults()
	rules.MorningDigest = app.Digest{Enabled: true, Time: "08:30", Channels: []string{"discord", "telegram"}}
	if _, err = pool.Exec(ctx, `INSERT INTO user_prefs(user_id,timezone,prefs,updated_at) VALUES($1,'Europe/Berlin',jsonb_build_object('notifications',$2::jsonb),0)`, owner, rules); err != nil {
		t.Fatal(err)
	}
	if err = r.ScheduleDigests(ctx, run); err != nil {
		t.Fatal(err)
	}
	createReminder(t, pool)
	if err = r.ScheduleDigests(ctx, run.Add(-time.Minute)); err != nil {
		t.Fatal(err)
	}
	count := func(want int) {
		t.Helper()
		var n int
		if err := pool.QueryRow(ctx, `SELECT count(DISTINCT (o.channel,r.local_date)) FROM workspace_notification_outbox o JOIN morning_digest_runs r ON r.owner_id=o.owner_id AND r.channel=o.channel AND r.local_date=to_char(o.fire_at AT TIME ZONE 'Europe/Berlin','YYYY-MM-DD') WHERE o.owner_id=$1 AND o.task_id IS NULL AND o.body<>''`, owner).Scan(&n); err != nil || n != want {
			t.Fatal(n, err)
		}
		var total int
		if err := pool.QueryRow(ctx, "SELECT count(*) FROM workspace_notification_outbox WHERE owner_id=$1 AND task_id IS NULL", owner).Scan(&total); err != nil || total != want {
			t.Fatal(total, err)
		}
	}
	count(0)
	done := make(chan error, 2)
	for range 2 {
		go func() { done <- r.ScheduleDigests(ctx, run) }()
	}
	for range 2 {
		if err := <-done; err != nil {
			t.Fatal(err)
		}
	}
	count(2)
	if _, err = pool.Exec(ctx, "UPDATE telegram_bindings SET enabled=false WHERE owner_id=$1", owner); err != nil {
		t.Fatal(err)
	}
	if err = r.ScheduleDigests(ctx, run.AddDate(0, 0, 1)); err != nil {
		t.Fatal(err)
	}
	count(3)
}
