package notification_test

import (
	"context"
	"github.com/jackc/pgx/v5/pgxpool"
	app "github.com/pluto-han/taskflow/internal/application/notification"
	g "github.com/pluto-han/taskflow/internal/domain/graph"
	w "github.com/pluto-han/taskflow/internal/domain/workspace"
	integration "github.com/pluto-han/taskflow/internal/infra/persistence/integration"
	infra "github.com/pluto-han/taskflow/internal/infra/persistence/notification"
	workspace "github.com/pluto-han/taskflow/internal/infra/persistence/workspace"
	"github.com/pluto-han/taskflow/test/support/testdb"
	"testing"
	"time"
)

type fixtureSender struct{ app.ChannelSender }

func (f fixtureSender) CredentialFingerprint() string { return "fixture" }

const owner = "00000000-0000-4000-8000-000000000050"

func channelFixture(t *testing.T) (*pgxpool.Pool, *infra.Repository) {
	t.Helper()
	pool := testdb.Channels(t)
	ctx := context.Background()
	if _, err := pool.Exec(ctx, "INSERT INTO users(id,email,password_hash) VALUES ($1,'channels@example.com','test')", owner); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		pool.Exec(ctx, "DELETE FROM notification_cooldowns WHERE scope='discord:channel:222'")
		pool.Exec(ctx, "DELETE FROM discord_bindings WHERE owner_id=$1", owner)
		pool.Exec(ctx, "DELETE FROM users WHERE id=$1", owner)
	})
	if _, err := pool.Exec(ctx, `INSERT INTO discord_bindings(owner_id,guild_id,channel_id,channel_name,discord_user_id,bound_at) VALUES($1,'111','222','test','333',now())`, owner); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO telegram_bindings(owner_id,chat_id,bound_at) VALUES($1,'444',now())`, owner); err != nil {
		t.Fatal(err)
	}
	return pool, infra.NewMulti(pool, app.Dispatcher{"telegram": fixtureSender{}, "discord": fixtureSender{}})
}
func createReminder(t *testing.T, pool *pgxpool.Pool) {
	t.Helper()
	task := g.Task{ID: "00000000-0000-4000-8000-000000000051", Title: "Reminder", Status: "open", Due: time.Now().UTC().Add(10 * time.Minute).Format("2006-01-02T15:04"), Reminder: &g.Reminder{}}
	_, err := workspace.New(pool).Apply(context.Background(), owner, w.Request{ID: "00000000-0000-4000-8000-000000000052", Ops: []w.Operation{{Type: "create_task", Task: task}}}, make([]byte, 32))
	if err != nil {
		t.Fatal(err)
	}
}
func TestWorkspaceFanout(t *testing.T) {
	pool, r := channelFixture(t)
	ctx := context.Background()
	createReminder(t, pool)
	h, err := r.History(ctx, owner)
	if err != nil || len(h) != 2 || h[0].Channel == h[1].Channel {
		t.Fatal(h, err)
	}
	if _, err = pool.Exec(ctx, "INSERT INTO notification_cooldowns(scope,until_at) VALUES('discord:channel:222',now()+interval '10 minutes')"); err != nil {
		t.Fatal(err)
	}
	c, err := r.Claim(ctx)
	if err != nil || c == nil || c.ChannelType != "telegram" {
		t.Fatal(c, err)
	}
	if ok, err := r.Preflight(ctx, c); err != nil || !ok {
		t.Fatal(ok, err)
	}
	if err = integration.New(pool).UpdateChannel(ctx, owner, "telegram", 1, nil); err != nil {
		t.Fatal(err)
	}
	if err = r.Finish(ctx, c, app.Delivery{Status: "sent"}); err != nil {
		t.Fatal(err)
	}
	h, err = r.History(ctx, owner)
	if err != nil {
		t.Fatal(err)
	}
	for _, item := range h {
		if item.Channel == "telegram" && item.Status != "canceled" || item.Channel == "discord" && item.Status != "pending" {
			t.Fatal(item)
		}
	}
}
