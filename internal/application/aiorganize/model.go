package applicationaiorganize

import "errors"

var (
	ErrNoKey       = errors.New("AI_SECRET_KEY_NOT_CONFIGURED")
	ErrBlocked     = errors.New("AI_PRIVATE_NETWORK_BLOCKED")
	ErrURL         = errors.New("AI_INVALID_BASE_URL")
	ErrAuth        = errors.New("AI_AUTH_FAILED")
	ErrTimeout     = errors.New("AI_TIMEOUT")
	ErrUnavailable = errors.New("AI_UNREACHABLE")
	ErrResponse    = errors.New("AI_INVALID_RESPONSE")
)

type Model struct {
	BaseURL, APIKey, TextModel, VisionModel string
}
