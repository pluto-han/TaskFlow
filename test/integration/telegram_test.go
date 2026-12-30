package integration_test

import (
	"context"
	app "github.com/pluto-han/taskflow/internal/application/integration"
	notification "github.com/pluto-han/taskflow/internal/application/notification"
	domain "github.com/pluto-han/taskflow/internal/domain/integration"
	infra "github.com/pluto-han/taskflow/internal/infra/persistence/integration"
	"github.com/pluto-han/taskflow/test/support/testdb"
	"testing"
	"time"
)

func TestTelegramBinding(t *testing.T) {
	pool := testdb.Channels(t)
	ctx := context.Background()
	const owner = "00000000-0000-4000-8000-000000000049"
	if _, err := pool.Exec(ctx, "INSERT INTO users(id,email,password_hash) VALUES ($1,'binding@example.com','test')", owner); err != nil {
		t.Fatal(err)
	}
	defer pool.Exec(ctx, "DELETE FROM users WHERE id=$1", owner)
	now := time.Now()
	repo := infra.NewWithClock(pool, func() time.Time { return now })
	s := app.Channels{Repo: repo, BotUsername: "fixture_bot"}
	target := app.TelegramTarget{UpdateID: 123, ChatID: "456", Username: "fixture"}
	code, err := s.IssueTelegram(ctx, owner)
	if err != nil {
		t.Fatal(err)
	}
	now = now.Add(10 * time.Minute)
	if err = s.BindTelegram(ctx, code.Code, target); err != domain.ErrCode {
		t.Fatal("expired", err)
	}
	for range 3 {
		code, err = s.IssueTelegram(ctx, owner)
		if err != nil {
			t.Fatal(err)
		}
	}
	if _, err = s.IssueTelegram(ctx, owner); err != domain.ErrLimited {
		t.Fatal("rate", err)
	}
	if err = s.BindTelegram(ctx, code.Code, target); err != nil {
		t.Fatal(err)
	}
	if err = s.BindTelegram(ctx, code.Code, target); err != domain.ErrCode {
		t.Fatal("reuse", err)
	}
	st, err := repo.ChannelStatus(ctx, owner, "telegram", "")
	if err != nil || !st.Bound || st.Version != 2 || st.Target != "456" {
		t.Fatal(st, err)
	}
	sender := new(testSender)
	s.Senders = notification.Dispatcher{"telegram": sender}
	defer pool.Exec(ctx, "DELETE FROM notification_cooldowns WHERE scope=$1", "telegram:test:"+owner)
	if err = s.Test(ctx, owner, "telegram"); err != nil {
		t.Fatal(err)
	}
	if err = s.Test(ctx, owner, "telegram"); err != domain.ErrLimited || sender.calls != 1 {
		t.Fatal("test limit", err)
	}
	off := false
	if err = repo.UpdateChannel(ctx, owner, "telegram", 2, &off); err != nil {
		t.Fatal(err)
	}
	if err = repo.UpdateChannel(ctx, owner, "telegram", 2, nil); err != domain.ErrConflict {
		t.Fatal("conflict", err)
	}
	if err = repo.UpdateChannel(ctx, owner, "telegram", 3, nil); err != nil {
		t.Fatal(err)
	}
}

type testSender struct {
	notification.ChannelSender
	calls int
}

func (s *testSender) CredentialFingerprint() string { return "fixture" }
func (s *testSender) Send(_ context.Context, p notification.DeliveryPayload) (notification.SendResult, error) {
	if p.Target == "456" {
		s.calls++
	}
	return notification.SendResult{Status: 200}, nil
}
func (s *testSender) Classify(notification.DeliveryPayload, int, notification.SendResult, error, func() time.Time) notification.Delivery {
	return notification.Delivery{Status: "sent"}
}
