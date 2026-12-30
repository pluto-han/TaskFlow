package applicationintegration

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	notification "github.com/pluto-han/taskflow/internal/application/notification"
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
	ReserveTest(context.Context, account.UserID, string) error
	SaveCooldown(context.Context, notification.Delivery) error
	IssueTelegram(context.Context, account.UserID, []byte) (time.Time, error)
	BindTelegram(context.Context, []byte, TelegramTarget) error
	ChannelStatus(context.Context, account.UserID, string, string) (ChannelStatus, error)
	UpdateChannel(context.Context, account.UserID, string, int64, *bool) error
}
type Channels struct {
	Senders     notification.Dispatcher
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

func (c *Channels) Status(ctx context.Context, owner account.UserID, channel string) (ChannelStatus, error) {
	sender := c.Senders[channel]
	fp := ""
	if sender != nil {
		fp = sender.CredentialFingerprint()
	}
	r, err := c.Repo.ChannelStatus(ctx, owner, channel, fp)
	r.Enabled = sender != nil
	return r, err
}
func (c *Channels) Test(ctx context.Context, owner account.UserID, channel string) error {
	st, err := c.Status(ctx, owner, channel)
	if err != nil {
		return err
	}
	if !st.Enabled || !st.Bound || !st.ChannelEnabled {
		return domain.ErrInvalid
	}
	if st.CooldownUntil != nil {
		return domain.ErrLimited
	}
	if err = c.Repo.ReserveTest(ctx, owner, channel); err != nil {
		return err
	}
	var nonce [12]byte
	if _, err = rand.Read(nonce[:]); err != nil {
		return err
	}
	p := notification.DeliveryPayload{EventID: hex.EncodeToString(nonce[:]), Channel: channel, Target: st.Target, MentionUser: st.MentionUser, Title: "TaskFlow test reminder"}
	sender := c.Senders[channel]
	result, err := sender.Send(ctx, p)
	d := sender.Classify(p, 1, result, err, time.Now)
	if d.CooldownScope != "" {
		if err = c.Repo.SaveCooldown(ctx, d); err != nil {
			return err
		}
	}
	if result.Status == 429 {
		return domain.ErrLimited
	}
	if d.Status != "sent" {
		return domain.ErrDelivery
	}
	return nil
}
