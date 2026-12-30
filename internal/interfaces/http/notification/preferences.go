package interfaceshttpnotification

import (
	"encoding/json"
	"errors"
	"github.com/gin-gonic/gin"
	domain "github.com/pluto-han/taskflow/internal/application/notification"
	"github.com/pluto-han/taskflow/internal/httpapi"
	middleware "github.com/pluto-han/taskflow/internal/interfaces/http/middleware"
	"io"
)

func (h *Handler) Preferences(c *gin.Context) {
	p, _ := middleware.CurrentPrincipal(c.Request.Context())
	if h.service == nil {
		httpapi.WriteError(c, 503, "CHANNEL_DISABLED", "Notifications unavailable")
		return
	}
	ctx, owner := c.Request.Context(), string(p.UserID)
	var result domain.Preferences
	var err error
	if c.Request.Method == "GET" {
		result, err = h.service.Preferences(ctx, owner)
	} else {
		var in struct {
			Version       *int64 `json:"prefs_version"`
			Notifications struct {
				domain.Rules
				Lead  *int  `json:"default_lead_minutes"`
				Skip  *bool `json:"skip_blocked"`
				Quiet struct {
					domain.QuietHours
					Enabled *bool `json:"enabled"`
				} `json:"quiet_hours"`
				Digest struct {
					domain.Digest
					Enabled *bool `json:"enabled"`
				} `json:"morning_digest"`
			} `json:"notifications"`
		}
		dec := json.NewDecoder(c.Request.Body)
		dec.DisallowUnknownFields()
		n := &in.Notifications
		if dec.Decode(&in) != nil || dec.Decode(new(any)) != io.EOF || in.Version == nil || n.Lead == nil || n.Skip == nil || n.Quiet.Enabled == nil || n.Digest.Enabled == nil {
			err = domain.ErrInvalid
		} else {
			rules := n.Rules
			rules.DefaultLeadMinutes, rules.SkipBlocked = *n.Lead, *n.Skip
			rules.QuietHours, rules.MorningDigest = n.Quiet.QuietHours, n.Digest.Digest
			rules.QuietHours.Enabled, rules.MorningDigest.Enabled = *n.Quiet.Enabled, *n.Digest.Enabled
			result, err = h.service.SavePreferences(ctx, owner, domain.Preferences{Version: *in.Version, Notifications: rules})
		}
	}
	switch {
	case errors.Is(err, domain.ErrInvalid):
		httpapi.WriteError(c, 400, "INVALID_NOTIFICATION_PREFERENCES", "Invalid notification preferences")
	case errors.Is(err, domain.ErrConflict):
		httpapi.WriteError(c, 409, "PREFERENCES_CONFLICT", "Reload preferences and try again")
	case err != nil:
		httpapi.InternalError(c)
	default:
		c.JSON(200, result)
	}
}
