package config_test

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	infraconfig "github.com/pluto-han/taskflow/internal/infra/config"
)

func TestNotificationTokenOptIn(t *testing.T) {
	path := filepath.Join(t.TempDir(), "token")
	if e := os.WriteFile(path, []byte("fixture-secret\n"), 0600); e != nil {
		t.Fatal(e)
	}
	t.Setenv("DISCORD_BOT_TOKEN_FILE", path)
	c := infraconfig.Config{}
	on, e := c.NotificationToken()
	if e != nil || on || c.DiscordBotToken != "" {
		t.Fatal("default enabled")
	}
	c.DiscordSender = "true"
	on, e = c.NotificationToken()
	if e != nil || !on || c.DiscordBotToken != "fixture-secret" {
		t.Fatal("valid file rejected")
	}
	c.DiscordSender = "TRUE"
	if _, e = c.NotificationToken(); e == nil {
		t.Fatal("bad flag")
	}
	c.DiscordSender = "true"
	if e = os.WriteFile(path, []byte(strings.Repeat("x", 4097)), 0600); e != nil {
		t.Fatal(e)
	}
	if _, e = c.NotificationToken(); e == nil {
		t.Fatal("oversize token")
	}
}

func TestTelegramCredentials(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "fixture")
	if err := os.WriteFile(path, []byte("fixture\n"), 0600); err != nil {
		t.Fatal(err)
	}
	t.Setenv("TASKFLOW_TELEGRAM_SENDER_ENABLED", "false")
	c := infraconfig.Load()
	if ok, err := c.TelegramCredentials(); ok || err != nil {
		t.Fatal("disabled", err)
	}
	t.Setenv("TASKFLOW_TELEGRAM_SENDER_ENABLED", "true")
	t.Setenv("TELEGRAM_BOT_USERNAME", "fixture_bot")
	t.Setenv("TELEGRAM_BOT_TOKEN_FILE", path)
	t.Setenv("TELEGRAM_WEBHOOK_SECRET_FILE", dir)
	c = infraconfig.Load()
	if _, err := c.TelegramCredentials(); err == nil {
		t.Fatal("accepted directory")
	}
	t.Setenv("TELEGRAM_WEBHOOK_SECRET_FILE", path)
	if ok, err := c.TelegramCredentials(); !ok || err != nil || c.TelegramBotToken != "fixture" || c.TelegramWebhookSecret != "fixture" {
		t.Fatal("credentials", err)
	}
}
