package infraai

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	app "github.com/pluto-han/taskflow/internal/application/aiorganize"
	"io"
	"net/http"
	"strings"
	"time"
)

type Client struct {
	private bool
	http    *http.Client
}

func NewClient(private bool) *Client        { return &Client{private, NewHTTPClient(private)} }
func (c *Client) Validate(url string) error { return ValidateURL(url, c.private) }
func (c *Client) TestConnection(ctx context.Context, m app.Model) error {
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	_, e := c.send(ctx, m, map[string]any{"model": m.TextModel, "messages": []any{map[string]string{"role": "user", "content": "Reply OK"}}, "max_tokens": 1})
	return e
}
func (c *Client) Chat(ctx context.Context, m app.Model, system, user string, images []string) (string, error) {
	ctx, cancel := context.WithTimeout(ctx, 85*time.Second)
	defer cancel()
	model := m.TextModel
	var content any = user
	if len(images) > 0 {
		if m.VisionModel != "" {
			model = m.VisionModel
		}
		parts := []any{map[string]string{"type": "text", "text": user}}
		for _, url := range images {
			parts = append(parts, map[string]any{"type": "image_url", "image_url": map[string]string{"url": url}})
		}
		content = parts
	}
	return c.send(ctx, m, map[string]any{"model": model, "messages": []any{map[string]string{"role": "system", "content": system}, map[string]any{"role": "user", "content": content}}})
}
func (c *Client) send(ctx context.Context, m app.Model, payload any) (string, error) {
	if e := c.Validate(m.BaseURL); e != nil {
		return "", e
	}
	body, e := json.Marshal(payload)
	if e != nil {
		return "", e
	}
	req, e := http.NewRequestWithContext(ctx, "POST", strings.TrimRight(m.BaseURL, "/")+"/chat/completions", bytes.NewReader(body))
	if e != nil {
		return "", app.ErrURL
	}
	req.Header.Set("Content-Type", "application/json")
	if m.APIKey != "" {
		req.Header.Set("Authorization", "Bearer "+m.APIKey)
	}
	resp, e := c.http.Do(req)
	if e != nil {
		if errors.Is(e, app.ErrBlocked) {
			return "", app.ErrBlocked
		}
		if errors.Is(e, context.DeadlineExceeded) {
			return "", app.ErrTimeout
		}
		return "", app.ErrUnavailable
	}
	defer resp.Body.Close()
	if resp.StatusCode == 401 || resp.StatusCode == 403 {
		return "", app.ErrAuth
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return "", app.ErrUnavailable
	}
	var out struct {
		Choices []struct{ Message struct{ Content string } }
	}
	data, e := io.ReadAll(io.LimitReader(resp.Body, (1<<20)+1))
	if errors.Is(e, context.DeadlineExceeded) {
		return "", app.ErrTimeout
	}
	if e != nil || len(data) > 1<<20 || json.Unmarshal(data, &out) != nil || len(out.Choices) == 0 {
		return "", app.ErrResponse
	}
	return out.Choices[0].Message.Content, nil
}
