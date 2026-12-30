// Package applicationnotification processes transactional outbox deliveries.
package applicationnotification

import (
	"context"
	"crypto/rand"
	"errors"
	"time"
)

const MaxAttempts = 8

type Event struct {
	ID            string
	RuleID        string
	TaskID        string
	ScheduledDate string
	Title         string
	Status        string
	Attempts      int
	LastError     string
	CreatedAt     time.Time
}

type Claim struct {
	Event
	Token, Channel, MentionUser, ChannelType, Body string
	Workspace                                      bool
	Reclaimed                                      bool
}

type Observer interface {
	ObserveNotificationPoll(bool)
	ObserveNotificationSend(int, bool)
	ObserveNotificationReclaim()
}

type Sender interface {
	Send(context.Context, string, string, string, string) (SendResult, error)
}

type Service struct {
	repo     Repository
	senders  Dispatcher
	observer Observer
	now      func() time.Time
}

// WithObserver must be called before the worker starts.
func (s *Service) WithObserver(observer Observer) *Service {
	s.observer = observer
	return s
}

func New(repo Repository, sender Sender) *Service { return NewWithClock(repo, sender, time.Now) }

func NewWithClock(repo Repository, sender Sender, now func() time.Time) *Service {
	senders := Dispatcher{}
	if sender != nil {
		senders["discord"] = DiscordAdapter{sender}
	}
	return &Service{repo: repo, senders: senders, now: now}
}

type DeliveryPayload struct{ EventID, Channel, Target, MentionUser, Title, Body string }
type ChannelSender interface {
	Channel() string
	CredentialFingerprint() string
	Send(context.Context, DeliveryPayload) (SendResult, error)
	Classify(DeliveryPayload, int, SendResult, error, func() time.Time) Delivery
}
type Dispatcher map[string]ChannelSender

func NewDispatcher(channels ...ChannelSender) Dispatcher {
	d := Dispatcher{}
	for _, c := range channels {
		d[c.Channel()] = c
	}
	return d
}
func NewService(repo Repository, d Dispatcher) *Service {
	return &Service{repo: repo, senders: d, now: time.Now}
}

func Backoff(attempt int) time.Duration {
	if attempt < 1 {
		attempt = 1
	}
	if attempt > 6 {
		attempt = 6
	}
	base := time.Duration(1<<uint(attempt-1)) * 15 * time.Second
	var b [1]byte
	if _, e := rand.Read(b[:]); e != nil {
		return base
	}

	return base + time.Duration(b[0])*base/1024
}

func (s *Service) ProcessOne(ctx context.Context) (bool, error) {
	if len(s.senders) == 0 {
		return false, errors.New("notification sender not configured")
	}

	c, e := s.repo.Claim(ctx)
	if e != nil || c == nil {
		return false, e
	}
	if c.Reclaimed && s.observer != nil {
		s.observer.ObserveNotificationReclaim()
	}
	valid, e := s.repo.Preflight(ctx, c)
	if e != nil || !valid {
		return true, e
	}

	if c.ChannelType == "" {
		c.ChannelType = "discord"
	}
	sender := s.senders[c.ChannelType]
	if sender == nil {
		return true, s.repo.Finish(ctx, c, Delivery{Status: "canceled", Reason: "channel_disabled"})
	}
	p := DeliveryPayload{EventID: c.ID, Channel: c.ChannelType, Target: c.Channel, MentionUser: c.MentionUser, Title: c.Title, Body: c.Body}
	result, sendErr := sender.Send(ctx, p)
	if s.observer != nil {
		s.observer.ObserveNotificationSend(result.Status, sendErr != nil)
	}
	if ctx.Err() != nil {
		return true, ctx.Err()
	}
	if e = s.repo.Finish(ctx, c, sender.Classify(p, c.Attempts, result, sendErr, s.now)); e != nil {
		return true, e
	}

	return true, nil
}

func (s *Service) List(ctx context.Context, owner string) ([]Event, error) {
	return s.repo.List(ctx, owner)
}

type Repository interface {
	ScheduleDigests(context.Context, time.Time) error
	Preferences(context.Context, string) (Preferences, error)
	SavePreferences(context.Context, string, Preferences) (Preferences, error)
	History(context.Context, string) ([]HistoryEvent, error)
	List(context.Context, string) ([]Event, error)
	Claim(context.Context) (*Claim, error)
	Preflight(context.Context, *Claim) (bool, error)
	Finish(context.Context, *Claim, Delivery) error
}

type Delivery struct {
	Status        string
	Reason        string
	Delay         time.Duration
	CooldownScope string
	CooldownUntil time.Time
}

func (s *Service) History(ctx context.Context, owner string) ([]HistoryEvent, error) {
	return s.repo.History(ctx, owner)
}
func (s *Service) Preferences(ctx context.Context, owner string) (Preferences, error) {
	return s.repo.Preferences(ctx, owner)
}
func (s *Service) SavePreferences(ctx context.Context, owner string, p Preferences) (Preferences, error) {
	if p.Version < 0 || !p.Notifications.Valid() {
		return p, ErrInvalid
	}
	return s.repo.SavePreferences(ctx, owner, p)
}

func (s *Service) ScheduleDigests(ctx context.Context) error {
	return s.repo.ScheduleDigests(ctx, s.now())
}
