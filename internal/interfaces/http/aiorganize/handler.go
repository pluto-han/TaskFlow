package interfaceshttpaiorganize

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
	tools "github.com/pluto-han/taskflow/internal/application/agenttools"
	app "github.com/pluto-han/taskflow/internal/application/aiorganize"
	"github.com/pluto-han/taskflow/internal/httpapi"
	middleware "github.com/pluto-han/taskflow/internal/interfaces/http/middleware"
)

type Notifier interface{ Wake(string, int64) }

func Register(router *gin.Engine, s *app.Organizer, auth gin.HandlerFunc, n Notifier) {
	group := router.Group("/v1/ai", auth)
	group.GET("/config", func(c *gin.Context) { v, e := s.Get(c.Request.Context(), user(c)); respond(c, v, e) })
	group.DELETE("/config", func(c *gin.Context) {
		if e := s.Delete(c.Request.Context(), user(c)); e != nil {
			respond(c, nil, e)
			return
		}
		c.Status(http.StatusNoContent)
	})
	group.PUT("/config", func(c *gin.Context) {
		in := app.Input{Settings: app.Defaults()}
		if !decode(c, &in) {
			return
		}
		v, e := s.Save(c.Request.Context(), user(c), in)
		respond(c, v, e)
	})
	group.POST("/config/test", func(c *gin.Context) {
		in := app.Input{Settings: app.Defaults()}
		if !decode(c, &in) {
			return
		}
		v, e := s.TestConnection(c.Request.Context(), user(c), in)
		respond(c, v, e)
	})
	group.POST("/organize", func(c *gin.Context) {
		var r app.Request
		if !decode(c, &r) {
			return
		}
		// Extend the server's 15s write deadline only for model inference.
		if e := http.NewResponseController(c.Writer).SetWriteDeadline(time.Now().Add(90 * time.Second)); e != nil && !errors.Is(e, http.ErrNotSupported) {
			httpapi.InternalError(c)
			return
		}
		v, e := s.Organize(c.Request.Context(), user(c), r)
		respond(c, v, e)
	})
	group.POST("/organize/apply", func(c *gin.Context) {
		var r app.Selection
		if !decode(c, &r) {
			return
		}
		owner := user(c)
		v, e := s.Apply(c.Request.Context(), owner, r)
		if e == nil {
			n.Wake(owner, v.Seq)
		}
		respond(c, v, e)
	})
}

func user(c *gin.Context) string {
	p, _ := middleware.CurrentPrincipal(c.Request.Context())
	return string(p.UserID)
}

func decode(c *gin.Context, v any) bool {
	d := json.NewDecoder(c.Request.Body)
	d.DisallowUnknownFields()
	if d.Decode(v) != nil || d.Decode(new(any)) != io.EOF {
		respond(c, nil, app.ErrInvalid)
		return false
	}
	return true
}

func respond(c *gin.Context, v any, e error) {
	if e == nil {
		c.JSON(200, v)
		return
	}
	var te *tools.ToolError
	if errors.As(e, &te) {
		switch {
		case te.Code == "CYCLE_DETECTED":
			httpapi.WriteError(c, 400, "CYCLE_DETECTED", te.Message)
		case te.Status == 409:
			httpapi.WriteError(c, 409, "AI_PLAN_CONFLICT", te.Message)
		case te.Status == 404:
			httpapi.WriteError(c, 404, "AI_TARGET_NOT_FOUND", te.Message)
		default:
			httpapi.WriteError(c, 400, "AI_INVALID_REQUEST", te.Message)
		}
		return
	}
	switch e {
	case app.ErrNoKey:
		httpapi.WriteError(c, 503, "AI_SECRET_KEY_NOT_CONFIGURED", "Configure TASKFLOW_SECRET_KEY before saving an API key.")
	case app.ErrBlocked:
		httpapi.WriteError(c, 400, "AI_PRIVATE_NETWORK_BLOCKED", "Use HTTPS and a public host, or enable TASKFLOW_AI_ALLOW_PRIVATE_NETWORK=true for local models.")
	case app.ErrURL:
		httpapi.WriteError(c, 400, "AI_INVALID_BASE_URL", "Invalid model base URL.")
	case app.ErrAuth:
		httpapi.WriteError(c, 502, "AI_AUTH_FAILED", "Model provider rejected authentication.")
	case app.ErrTimeout:
		httpapi.WriteError(c, 504, "AI_TIMEOUT", "Model provider timed out.")
	case app.ErrUnavailable:
		httpapi.WriteError(c, 502, "AI_UNREACHABLE", "Model provider is unavailable.")
	case app.ErrResponse:
		httpapi.WriteError(c, 502, "AI_INVALID_RESPONSE", "Model returned an invalid response.")
	case app.ErrInvalid:
		httpapi.WriteError(c, 400, "AI_INVALID_REQUEST", "Invalid AI settings, input or task selection.")
	case app.ErrMissing:
		httpapi.WriteError(c, 400, "AI_NOT_CONFIGURED", "Configure a model before organizing.")
	default:
		httpapi.InternalError(c)
	}
}
