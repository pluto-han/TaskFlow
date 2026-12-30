package applicationnotification

import (
	"time"
)

type SendResult struct {
	Status     int
	RetryAfter time.Duration
	Global     bool
	Bucket     string
}

type HistoryEvent struct {
	ID        string    `json:"id"`
	Channel   string    `json:"channel"`
	TaskTitle string    `json:"task_title"`
	Status    string    `json:"status"`
	Attempts  int       `json:"attempts"`
	LastError string    `json:"last_error"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
}
