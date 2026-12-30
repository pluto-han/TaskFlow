package infratelegram

import (
	"context"
	"errors"
	notification "github.com/pluto-han/taskflow/internal/application/notification"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"
)

type transport func(*http.Request) (*http.Response, error)

func (f transport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }
func TestClient(t *testing.T) {
	p := notification.DeliveryPayload{Target: "123", Title: "<plain>"}
	status := 429
	data := `{"parameters":{"retry_after":37}}`
	c, e := New("123:fixture", transport(func(r *http.Request) (*http.Response, error) {
		if status == 0 {
			return nil, errors.New("fixture")
		}
		if r.URL.Host != "api.telegram.org" || r.Method != "POST" {
			t.Fatal("destination")
		}
		return &http.Response{StatusCode: status, Body: io.NopCloser(strings.NewReader(data)), Header: http.Header{}}, nil
	}))
	if e != nil || c.client.Timeout != 5*time.Second || c.client.CheckRedirect(nil, nil) != http.ErrUseLastResponse {
		t.Fatal(e)
	}
	r, e := c.Send(context.Background(), p)
	d := c.Classify(p, 1, r, e, time.Now)
	if d.Delay != 37*time.Second || d.CooldownScope != "telegram:chat:123" {
		t.Fatal(d)
	}
	for code, reason := range map[int]string{401: "telegram_token_invalid", 403: "telegram_blocked", 400: "telegram_chat_missing", 503: "telegram_unavailable"} {
		d = c.Classify(p, 1, notification.SendResult{Status: code}, nil, time.Now)
		if d.Reason != reason {
			t.Fatal(d)
		}
	}
	status = 200
	data = strings.Repeat("x", 65537)
	if _, e = c.Send(context.Background(), p); e == nil {
		t.Fatal("oversize")
	}
	status = 0
	if _, e = c.Send(context.Background(), p); e == nil || strings.Contains(e.Error(), "fixture") {
		t.Fatal("token leak")
	}
}
