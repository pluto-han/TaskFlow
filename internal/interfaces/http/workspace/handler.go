package interfaceshttpworkspace

import (
	"encoding/json"
	"errors"
	"io"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"
	app "github.com/pluto-han/taskflow/internal/application/workspace"
	w "github.com/pluto-han/taskflow/internal/domain/workspace"
	"github.com/pluto-han/taskflow/internal/httpapi"
	middleware "github.com/pluto-han/taskflow/internal/interfaces/http/middleware"
	session "github.com/pluto-han/taskflow/internal/interfaces/http/session"
)

type Handler struct {
	service  *app.Service
	notifier *Notifier
}

func Register(router *gin.Engine, service *app.Service, sessionAuth gin.HandlerFunc, notifier *Notifier, origin ...string) {
	if notifier == nil {
		notifier = NewNotifier()
	}
	service.SetWake(notifier.Wake)
	h := &Handler{service: service, notifier: notifier}
	group := router.Group("/v1", h.authenticate(sessionAuth))
	h.registerSharing(router, group, origin)
	group.GET("/snapshot", h.snapshot)
	group.GET("/changes", h.changes)
	group.POST("/mutations", h.mutate)
	group.POST("/example-plan", h.mutate)
	group.POST("/undo/:seq", h.mutate)
	group.GET("/history", h.history)
	group.GET("/sync", h.sync)
	group.GET("/templates", h.listTemplates)
	group.POST("/templates", h.saveTemplate)
	group.DELETE("/templates/:id", h.deleteTemplate)
	group.GET("/tokens", h.tokens)
	group.POST("/tokens", h.tokens)
	group.DELETE("/tokens/:id", h.tokens)
}

// Workspace errors extend the legacy envelope with graph-specific details.
func fail(c *gin.Context, err error) {
	var cycle *w.CycleError
	var detail errorDetail
	status := 400
	switch {
	case errors.Is(err, w.ErrForbidden):
		status = 403
		detail = errorDetail{Code: "FORBIDDEN", Message: err.Error()}
	case errors.Is(err, w.ErrInvitation):
		status = 410
		detail = errorDetail{Code: "INVITATION_UNAVAILABLE", Message: err.Error()}
	case errors.As(err, &cycle):
		detail = errorDetail{Code: "CYCLE_DETECTED", Message: cycle.Error(), CyclePath: cycle.Path}
	case errors.Is(err, w.ErrInvalidPrefs):
		detail = errorDetail{Code: "INVALID_INPUT", Message: w.ErrInvalidPrefs.Error()}
	case errors.Is(err, w.ErrInvalidTimeboxing):
		detail = errorDetail{Code: "INVALID_INPUT", Message: w.ErrInvalidTimeboxing.Error()}
	case errors.Is(err, w.ErrInvalidPriority):
		detail = errorDetail{Code: "INVALID_INPUT", Message: w.ErrInvalidPriority.Error()}
	case errors.Is(err, w.ErrInvalid):
		detail = errorDetail{Code: "INVALID_REQUEST", Message: w.ErrInvalid.Error()}
	case errors.Is(err, w.ErrUnauthorized):
		status = 401
		detail = errorDetail{Code: "UNAUTHORIZED", Message: w.ErrUnauthorized.Error()}
	case errors.Is(err, w.ErrReadOnlyToken):
		status = 403
		detail = errorDetail{Code: "READ_ONLY_TOKEN", Message: w.ErrReadOnlyToken.Error()}
	case errors.Is(err, w.ErrConflict):
		status = 409
		detail = errorDetail{Code: "CONFLICT", Message: w.ErrConflict.Error()}
	case errors.Is(err, w.ErrIdempotencyConflict):
		status = 409
		detail = errorDetail{Code: "IDEMPOTENCY_CONFLICT", Message: w.ErrIdempotencyConflict.Error()}
	case errors.Is(err, w.ErrUndoConflict):
		status = 409
		detail = errorDetail{Code: "UNDO_CONFLICT", Message: w.ErrUndoConflict.Error()}
	case errors.Is(err, w.ErrResyncRequired):
		status = 410
		detail = errorDetail{Code: "RESYNC_REQUIRED", Message: w.ErrResyncRequired.Error()}
	default:
		c.Abort()
		httpapi.InternalError(c)
		return
	}
	c.AbortWithStatusJSON(status, gin.H{"error": detail})
}

func (h *Handler) authenticate(sessionAuth gin.HandlerFunc) gin.HandlerFunc {
	return func(c *gin.Context) {
		headers := c.Request.Header.Values("Authorization")
		fields := strings.Fields(c.GetHeader("Authorization"))
		if len(headers) != 1 || len(fields) != 2 || !strings.EqualFold(fields[0], "Bearer") || !strings.HasPrefix(fields[1], "tf_") {
			sessionAuth(c)
			return
		}
		// Let RequireSession handle even malformed recognized cookies as ambiguous.
		for _, line := range c.Request.Header.Values("Cookie") {
			for _, part := range strings.Split(line, ";") {
				name, _, _ := strings.Cut(strings.TrimSpace(part), "=")
				if name == session.SecureCookieName || name == session.DevelopmentCookieName {
					sessionAuth(c)
					return
				}
			}
		}
		tok, err := h.service.AuthenticateIdentity(c.Request.Context(), fields[1])
		if err != nil {
			fail(c, err)
			return
		}
		if c.Request.Method != "GET" && tok.Scope != "write" {
			fail(c, w.ErrReadOnlyToken)
			return
		}
		c.Set("workspace_user", tok.UserID)
		c.Set("workspace_actor", tok.Name)
		c.Next()
	}
}

func user(c *gin.Context) string {
	if id := c.GetString("workspace_user"); id != "" {
		return id
	}
	p, _ := middleware.CurrentPrincipal(c.Request.Context())
	return string(p.UserID)
}

func decode(c *gin.Context, v any, optional bool) bool {
	d := json.NewDecoder(c.Request.Body)
	d.DisallowUnknownFields()
	err := d.Decode(v)
	if optional && err == io.EOF {
		return true
	}
	var typeErr *json.UnmarshalTypeError
	if errors.As(err, &typeErr) {
		field := typeErr.Field
		switch field[strings.LastIndexByte(field, '.')+1:] {
		case "estimate_min", "scheduled_start_min", "scheduled_duration_min":
			err = w.ErrInvalidTimeboxing
		}
	}
	if errors.Is(err, w.ErrInvalidPrefs) || errors.Is(err, w.ErrInvalidPriority) || errors.Is(err, w.ErrInvalidTimeboxing) {
		fail(c, err)
		return false
	}
	if err != nil || d.Decode(new(any)) != io.EOF {
		fail(c, w.ErrInvalid)
		return false
	}
	return true
}

func (h *Handler) snapshot(c *gin.Context) {
	s, err := h.service.Snapshot(c.Request.Context(), user(c))
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(200, snapshotDTO(s))
}

func (h *Handler) changes(c *gin.Context) {
	since, err := strconv.ParseInt(c.DefaultQuery("since", "0"), 10, 64)
	if err != nil {
		fail(c, w.ErrInvalid)
		return
	}
	limit, _ := strconv.Atoi(c.DefaultQuery("limit", "100"))
	latest, bs, more, err := h.service.Changes(c.Request.Context(), user(c), since, limit)
	if err != nil {
		fail(c, err)
		return
	}
	cursor := latest
	if more {
		cursor = bs[len(bs)-1].Seq
	}
	c.JSON(200, gin.H{"seq": cursor, "latest_seq": latest, "batches": batchesDTO(bs), "has_more": more})
}

func (h *Handler) history(c *gin.Context) {
	limit, _ := strconv.Atoi(c.DefaultQuery("limit", "100"))
	bs, err := h.service.History(c.Request.Context(), user(c), limit)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(200, gin.H{"batches": batchesDTO(bs)})
}

func (h *Handler) mutate(c *gin.Context) {
	ctx, u := c.Request.Context(), user(c)
	actor := c.GetString("workspace_actor")
	var b w.Batch
	var err error
	var r request
	if c.FullPath() == "/v1/mutations" {
		if !decode(c, &r, false) {
			return
		}
		b, err = h.service.MutateAs(ctx, u, actor, r.ID, r.operations())
	} else {
		var body struct {
			ID string `json:"id"`
		}
		if !decode(c, &body, true) {
			return
		}
		if body.ID == "" {
			body.ID = app.NewID()
		}
		if c.FullPath() == "/v1/example-plan" {
			b, err = h.service.ExamplePlanAs(ctx, u, actor, body.ID)
		} else {
			seq, parseErr := strconv.ParseInt(c.Param("seq"), 10, 64)
			if parseErr != nil {
				fail(c, w.ErrInvalid)
				return
			}
			b, err = h.service.UndoAs(ctx, u, actor, body.ID, seq)
		}
	}
	if err != nil {
		fail(c, err)
		return
	}
	h.notifier.Wake(u, b.Seq)
	c.JSON(200, batchDTO(b))
}

func (h *Handler) tokens(c *gin.Context) {
	ctx, u := c.Request.Context(), user(c)
	switch c.Request.Method {
	case "GET":
		tokens, err := h.service.Tokens(ctx, u)
		if err != nil {
			fail(c, err)
			return
		}
		out := make([]gin.H, len(tokens))
		for i, t := range tokens {
			out[i] = tokenDTO(t)
		}
		c.JSON(200, gin.H{"tokens": out})
	case "POST":
		var input struct {
			Name      string `json:"name"`
			Scope     string `json:"scope"`
			ExpiresAt *int64 `json:"expires_at"`
		}
		if !decode(c, &input, false) {
			return
		}
		token, secret, err := h.service.CreateToken(ctx, u, input.Name, input.Scope, input.ExpiresAt)
		if err != nil {
			fail(c, err)
			return
		}
		out := tokenDTO(token)
		out["secret"] = secret
		c.JSON(201, out)
	case "DELETE":
		if err := h.service.Revoke(ctx, u, c.Param("id")); err != nil {
			fail(c, err)
			return
		}
		c.Status(204)
	}
}
