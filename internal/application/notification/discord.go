package applicationnotification

import (
	"context"
	"strings"
	"time"
)

// DiscordAdapter preserves the original sender contract and nonce format.
type DiscordAdapter struct{ Sender }

func (d DiscordAdapter) Channel() string { return "discord" }
func (d DiscordAdapter) CredentialFingerprint() string {
	if c, ok := d.Sender.(interface{ CredentialFingerprint() string }); ok {
		return c.CredentialFingerprint()
	}
	return "default"
}
func (d DiscordAdapter) Send(ctx context.Context, p DeliveryPayload) (SendResult, error) {
	title := p.Title
	if p.Body != "" {
		title += "\n" + p.Body
	}
	nonce := strings.ReplaceAll(p.EventID, "-", "")
	return d.Sender.Send(ctx, p.Target, nonce[:min(24, len(nonce))], title, p.MentionUser)
}
func (d DiscordAdapter) Classify(p DeliveryPayload, attempt int, result SendResult, sendErr error, now func() time.Time) Delivery {
	status, reason := "sent", ""
	delay := time.Duration(0)
	switch {
	case sendErr != nil:
		status, reason, delay = "retrying", "network", Backoff(attempt)
	case result.Status >= 200 && result.Status < 300:
	case result.Status == 429:
		status, reason, delay = "retrying", "rate_limited", result.RetryAfter
	case result.Status == 401:
		status, reason = "failed", "discord_token_invalid"
	case result.Status == 403:
		status, reason = "failed", "discord_permission"
	case result.Status == 404:
		status, reason = "failed", "discord_channel_missing"
	case result.Status >= 500:
		status, reason, delay = "retrying", "discord_unavailable", Backoff(attempt)
	default:
		status, reason = "failed", "discord_rejected"
	}
	if status == "retrying" && attempt >= MaxAttempts {
		status, reason = "failed", "attempts_exhausted"
	}
	out := Delivery{Status: status, Reason: reason, Delay: delay}
	if sendErr == nil && (result.Status == 429 || result.Status == 401 || result.Status == 403 || result.Status == 404 || (result.Status >= 200 && result.Status < 300 && result.RetryAfter > 0)) {
		scope := "channel:" + p.Target
		until := now().Add(delay)
		if result.Status >= 200 && result.Status < 300 {
			until = now().Add(result.RetryAfter)
		}
		if result.Global {
			scope = "global"
		}
		if result.Status == 401 {
			scope = "credential:" + d.CredentialFingerprint()
			until = time.Date(9999, 12, 31, 0, 0, 0, 0, time.UTC)
		}
		if result.Status == 403 || result.Status == 404 {
			scope = "channel:" + p.Target
			until = time.Date(9999, 12, 31, 0, 0, 0, 0, time.UTC)
		}
		out.CooldownScope = "discord:" + scope
		out.CooldownUntil = until
	}
	return out
}
