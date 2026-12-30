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
			Version       *int64       `json:"prefs_version"`
			Notifications domain.Rules `json:"notifications"`
		}
		dec := json.NewDecoder(c.Request.Body)
		dec.DisallowUnknownFields()
		if dec.Decode(&in) != nil || dec.Decode(new(any)) != io.EOF || in.Version == nil {
			err = domain.ErrInvalid
		} else {
			result, err = h.service.SavePreferences(ctx, owner, domain.Preferences{Version: *in.Version, Notifications: in.Notifications})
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
