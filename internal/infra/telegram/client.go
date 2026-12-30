package infratelegram

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"regexp"
	"time"

	notification "github.com/pluto-han/taskflow/internal/application/notification"
)

type Client struct {
	token  string
	client *http.Client
}

var tokenPattern = regexp.MustCompile("^[0-9]+:[a-zA-Z0-9_-]+$")
var chatPattern = regexp.MustCompile("^-?[1-9][0-9]{0,19}$")

func New(token string, transport http.RoundTripper) (*Client, error) {
	if !tokenPattern.MatchString(token) {
		return nil, errors.New("invalid telegram token")
	}
	return &Client{token: token, client: &http.Client{Transport: transport, Timeout: 5 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}}, nil
}
func (*Client) Channel() string { return "telegram" }
func (c *Client) CredentialFingerprint() string {
	sum := sha256.Sum256([]byte(c.token))
	return hex.EncodeToString(sum[:16])
}
func (c *Client) Send(ctx context.Context, p notification.DeliveryPayload) (notification.SendResult, error) {
	var result notification.SendResult
	if !chatPattern.MatchString(p.Target) {
		return result, errors.New("invalid telegram destination")
	}
	text := p.Title
	if p.Body != "" {
		text += "\n" + p.Body
	}
	body, err := json.Marshal(map[string]string{"chat_id": p.Target, "text": text})
	if err != nil {
		return result, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://api.telegram.org/bot"+c.token+"/sendMessage", bytes.NewReader(body))
	if err != nil {
		return result, errors.New("invalid telegram request")
	}
	req.Header.Set("Content-Type", "application/json")
	res, err := c.client.Do(req)
	if err != nil {
		return result, errors.New("telegram request failed")
	}
	defer res.Body.Close()
	data, err := io.ReadAll(io.LimitReader(res.Body, 65537))
	if err != nil || len(data) > 65536 {
		return result, errors.New("invalid telegram response")
	}
	var response struct {
		OK         bool `json:"ok"`
		Parameters struct {
			RetryAfter int64 `json:"retry_after"`
		} `json:"parameters"`
	}
	err = json.Unmarshal(data, &response)
	result.Status = res.StatusCode
	if res.StatusCode >= 200 && res.StatusCode < 300 && (err != nil || !response.OK) {
		return result, errors.New("invalid telegram acknowledgement")
	}
	if result.Status == 429 {
		seconds := response.Parameters.RetryAfter
		if seconds <= 0 {
			seconds = 60
		}
		result.RetryAfter = time.Duration(min(seconds, 9223372036)) * time.Second
	}
	return result, nil
}

func (c *Client) Classify(p notification.DeliveryPayload, attempt int, r notification.SendResult, err error, now func() time.Time) notification.Delivery {
	d := notification.Delivery{Status: "failed", Reason: "telegram_rejected"}
	switch {
	case err != nil || r.Status >= 500:
		d.Status, d.Reason, d.Delay = "retrying", "telegram_unavailable", notification.Backoff(attempt)
	case r.Status >= 200 && r.Status < 300:
		return notification.Delivery{Status: "sent"}
	case r.Status == 429:
		d.Status, d.Reason, d.Delay = "retrying", "rate_limited", r.RetryAfter
		d.CooldownScope, d.CooldownUntil = "telegram:chat:"+p.Target, now().Add(r.RetryAfter)
	case r.Status == 401 || r.Status == 403 || r.Status == 400:
		d.CooldownUntil = time.Date(9999, 12, 31, 0, 0, 0, 0, time.UTC)
		d.CooldownScope = "telegram:chat:" + p.Target
		switch r.Status {
		case 401:
			d.Reason, d.CooldownScope = "telegram_token_invalid", "telegram:credential:"+c.CredentialFingerprint()
		case 403:
			d.Reason = "telegram_blocked"
		case 400:
			d.Reason = "telegram_chat_missing"
		}
	}
	if d.Status == "retrying" && attempt >= notification.MaxAttempts {
		d.Status, d.Reason = "failed", "attempts_exhausted"
	}
	return d
}
