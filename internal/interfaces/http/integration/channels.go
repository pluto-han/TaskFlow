package interfaceshttpintegration

import (
	"encoding/json"
	"errors"
	"github.com/gin-gonic/gin"
	app "github.com/pluto-han/taskflow/internal/application/integration"
	domain "github.com/pluto-han/taskflow/internal/domain/integration"
	"github.com/pluto-han/taskflow/internal/httpapi"
	middleware "github.com/pluto-han/taskflow/internal/interfaces/http/middleware"
	"io"
	"time"
)

func channelError(c *gin.Context, err error) {
	switch {
	case errors.Is(err, domain.ErrConflict):
		httpapi.WriteError(c, 409, "CHANNEL_CONFLICT", "Reload the binding and try again")
	case errors.Is(err, domain.ErrLimited):
		c.Header("Retry-After", "60")
		httpapi.WriteError(c, 429, "RATE_LIMITED", "Please retry later")
	case errors.Is(err, domain.ErrInvalid):
		httpapi.WriteError(c, 400, "INVALID_CHANNEL", "Invalid channel request")
	case errors.Is(err, domain.ErrDelivery):
		httpapi.WriteError(c, 503, "DELIVERY_FAILED", "Test delivery failed")
	default:
		httpapi.InternalError(c)
	}
}
func RegisterChannels(r *gin.Engine, auth gin.HandlerFunc, s *app.Channels, discord *app.Service) {
	for _, channel := range []string{"discord", "telegram"} {
		g := r.Group("/v1/integrations/"+channel, auth)
		g.Use(func(c *gin.Context) {
			if s == nil || (channel == "discord" && discord == nil) {
				httpapi.WriteError(c, 503, "CHANNEL_DISABLED", "Channel unavailable")
				c.Abort()
			}
		})
		g.GET("", func(c *gin.Context) {
			p, _ := middleware.CurrentPrincipal(c.Request.Context())
			st, err := s.Status(c.Request.Context(), p.UserID, channel)
			if err != nil {
				channelError(c, err)
				return
			}
			if channel == "discord" {
				b, err := discord.Status(c.Request.Context(), p.UserID)
				if err != nil {
					channelError(c, err)
					return
				}
				c.JSON(200, struct {
					BindingResponse
					ChannelEnabled bool       `json:"channel_enabled"`
					PendingCount   int        `json:"pending_count"`
					CooldownUntil  *time.Time `json:"cooldown_until"`
					LastError      string     `json:"last_error"`
				}{bindingResponseFromResult(b), st.ChannelEnabled, st.PendingCount, st.CooldownUntil, st.LastError})
				return
			}
			c.JSON(200, st)
		})
		g.POST("/test", func(c *gin.Context) {
			p, _ := middleware.CurrentPrincipal(c.Request.Context())
			if err := s.Test(c.Request.Context(), p.UserID, channel); err != nil {
				channelError(c, err)
				return
			}
			c.Status(204)
		})
		update := func(c *gin.Context) {
			p, _ := middleware.CurrentPrincipal(c.Request.Context())
			var in struct {
				Version int64 `json:"version"`
				Enabled *bool `json:"enabled"`
			}
			d := json.NewDecoder(c.Request.Body)
			d.DisallowUnknownFields()
			if d.Decode(&in) != nil || d.Decode(new(any)) != io.EOF || (c.Request.Method == "PATCH") != (in.Enabled != nil) {
				channelError(c, domain.ErrInvalid)
				return
			}
			if err := s.Repo.UpdateChannel(c.Request.Context(), p.UserID, channel, in.Version, in.Enabled); err != nil {
				channelError(c, err)
				return
			}
			c.Status(204)
		}
		g.PATCH("", update)
		if channel == "discord" {
			h := New(discord)
			g.POST("/code", h.Issue)
			g.DELETE("", h.Unbind)
			continue
		}
		g.DELETE("", update)
		g.POST("/code", func(c *gin.Context) {
			if s.BotUsername == "" {
				httpapi.WriteError(c, 503, "TELEGRAM_DISABLED", "Telegram is unavailable")
				return
			}
			p, _ := middleware.CurrentPrincipal(c.Request.Context())
			code, err := s.IssueTelegram(c.Request.Context(), p.UserID)
			if err != nil {
				channelError(c, err)
				return
			}
			c.JSON(201, gin.H{"code": code.Code, "expires_at": code.ExpiresAt, "bot_username": s.BotUsername})
		})
	}
}
