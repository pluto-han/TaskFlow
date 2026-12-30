package applicationintegration

import (
	"context"
	"crypto/sha256"
	account "github.com/pluto-han/taskflow/internal/domain/account"
	domain "github.com/pluto-han/taskflow/internal/domain/integration"
	"time"
)

type ChannelStatus struct {
	Enabled        bool       `json:"enabled"`
	ChannelEnabled bool       `json:"channel_enabled"`
	Bound          bool       `json:"bound"`
	Version        int64      `json:"version"`
	ChatID         *string    `json:"chat_id"`
	Username       *string    `json:"username"`
	FirstName      *string    `json:"first_name"`
	BoundAt        *time.Time `json:"bound_at"`
	PendingCount   int        `json:"pending_count"`
	CooldownUntil  *time.Time `json:"cooldown_until"`
	LastError      string     `json:"last_error"`
	Target         string     `json:"-"`
	MentionUser    string     `json:"-"`
}
type TelegramTarget struct {
	UpdateID                    int64
	ChatID, Username, FirstName string
}
type ChannelRepository interface {
	IssueTelegram(context.Context, account.UserID, []byte) (time.Time, error)
	BindTelegram(context.Context, []byte, TelegramTarget) error
	ChannelStatus(context.Context, account.UserID, string, string) (ChannelStatus, error)
	UpdateChannel(context.Context, account.UserID, string, int64, *bool) error
}
type Channels struct {
	Repo        ChannelRepository
	BotUsername string
}

func (c *Channels) IssueTelegram(ctx context.Context, owner account.UserID) (domain.Code, error) {
	if c.BotUsername == "" {
		return domain.Code{}, domain.ErrInvalid
	}
	return issueCode(ctx, owner, c.Repo.IssueTelegram)
}
func (c *Channels) BindTelegram(ctx context.Context, code string, t TelegramTarget) error {
	if c.BotUsername == "" || !ValidCode(code) || t.UpdateID < 0 || !domain.Snowflake(t.ChatID) {
		return domain.ErrCode
	}
	hash := sha256.Sum256([]byte(code))
	return c.Repo.BindTelegram(ctx, hash[:], t)
}
