package interfaceshttpagent

import (
	"errors"
	"io"
	"strings"

	"github.com/gin-gonic/gin"
	a "github.com/pluto-han/taskflow/internal/application/agenttools"
	app "github.com/pluto-han/taskflow/internal/application/workspace"
	w "github.com/pluto-han/taskflow/internal/domain/workspace"
	"github.com/pluto-han/taskflow/internal/httpapi"
	middleware "github.com/pluto-han/taskflow/internal/interfaces/http/middleware"
	session "github.com/pluto-han/taskflow/internal/interfaces/http/session"
)

type WakeNotifier interface {
	Wake(user string, seq int64)
}

type Handler struct {
	workspace    *app.Service
	tools        *a.Executor
	notifier     WakeNotifier
	publicOrigin string
}

func New(ws *app.Service, tools *a.Executor, notifier WakeNotifier, publicOrigin string) *Handler {
	return &Handler{workspace: ws, tools: tools, notifier: notifier, publicOrigin: publicOrigin}
}

func (h *Handler) RegisterTools(router *gin.Engine, sessionAuth gin.HandlerFunc) {
	group := router.Group("/v1", h.authenticate(sessionAuth, false))
	group.GET("/tools", h.list)
	group.POST("/tools/:name", h.call)
	group.GET("/mcp/config", h.config)
}

func hasSessionCookie(c *gin.Context) bool {
	// Count malformed session cookies too, before parsing their values.
	for _, line := range c.Request.Header.Values("Cookie") {
		for _, part := range strings.Split(line, ";") {
			name, _, _ := strings.Cut(strings.TrimSpace(part), "=")
			if name == session.SecureCookieName || name == session.DevelopmentCookieName {
				return true
			}
		}
	}
	return false
}

func taskflowBearer(fields []string) bool {
	return len(fields) >= 2 && strings.EqualFold(fields[0], "Bearer") && strings.HasPrefix(fields[1], "tf_")
}

func (h *Handler) authenticate(sessionAuth gin.HandlerFunc, bearerOnly bool) gin.HandlerFunc {
	return func(c *gin.Context) {
		headers := c.Request.Header.Values("Authorization")
		fields := strings.Fields(c.GetHeader("Authorization"))
		valid := len(headers) == 1 && len(fields) == 2 && taskflowBearer(fields)
		if (valid || bearerOnly) && hasSessionCookie(c) {
			for _, header := range headers {
				if taskflowBearer(strings.Fields(header)) {
					c.Abort()
					httpapi.WriteError(c, 400, "AMBIGUOUS_CREDENTIALS", "use either a session or a bearer token")
					return
				}
			}
		}
		if !valid {
			if !bearerOnly && sessionAuth != nil {
				sessionAuth(c)
				return
			}
			c.Abort()
			httpapi.WriteError(c, 401, "UNAUTHORIZED", "authentication required")
			return
		}
		tok, err := h.workspace.AuthenticateIdentity(c.Request.Context(), fields[1])
		if err != nil {
			c.Abort()
			if errors.Is(err, w.ErrUnauthorized) {
				httpapi.WriteError(c, 401, "UNAUTHORIZED", "invalid token")
			} else {
				httpapi.InternalError(c)
			}
			return
		}
		c.Set("agent_user", tok.UserID)
		c.Set("agent_actor", tok.Name)
		c.Set("agent_scope", tok.Scope)
		c.Next()
	}
}

func (h *Handler) list(c *gin.Context) {
	var tools []gin.H
	for _, t := range h.tools.Tools() {
		tools = append(tools, gin.H{"name": t.Name, "description": t.Description, "kind": t.Kind,
			"read_only": t.Kind == a.KindRead, "destructive": t.Kind == a.KindDestructive, "input_schema": t.InputSchema})
	}
	c.JSON(200, gin.H{"tools": tools})
}

func (h *Handler) execute(c *gin.Context, tool a.ToolMeta, args []byte) (a.Reply, error) {
	user := c.GetString("agent_user")
	if user == "" {
		p, _ := middleware.CurrentPrincipal(c.Request.Context())
		user = string(p.UserID)
	}
	reply, err := h.tools.Call(c.Request.Context(), user, c.GetString("agent_actor"), tool.Name, args)
	if err == nil && tool.Kind != a.KindRead && reply.Seq != nil && h.notifier != nil {
		h.notifier.Wake(user, *reply.Seq)
	}
	return reply, err
}

func structured(reply a.Reply) gin.H {
	out := gin.H{"data": reply.Data}
	if reply.Seq != nil {
		out["seq"] = *reply.Seq
	}
	return out
}

func readOnlyDenied(c *gin.Context, tool a.ToolMeta) bool {
	return c.GetString("agent_scope") == "read" && tool.Kind != a.KindRead
}

func (h *Handler) call(c *gin.Context) {
	tool, ok := h.tools.Lookup(c.Param("name"))
	if !ok {
		httpapi.WriteError(c, 404, "TOOL_NOT_FOUND", "tool not found")
		return
	}
	if readOnlyDenied(c, tool) {
		httpapi.WriteError(c, 403, "READ_ONLY_TOKEN", "write scope required")
		return
	}
	raw, err := io.ReadAll(c.Request.Body)
	if err != nil {
		httpapi.WriteError(c, 400, "INVALID_REQUEST", "cannot read arguments")
		return
	}
	reply, err := h.execute(c, tool, raw)
	if err != nil {
		var detail *a.ToolError
		if !errors.As(err, &detail) {
			httpapi.InternalError(c)
			return
		}
		out := gin.H{"code": detail.Code, "message": detail.Message}
		if len(detail.CyclePath) > 0 {
			out["cycle_path"] = detail.CyclePath
		}
		c.JSON(detail.Status, gin.H{"error": out})
		return
	}
	out := structured(reply)
	out["text"] = reply.Text
	c.JSON(200, out)
}

func (h *Handler) config(c *gin.Context) {
	origin := strings.TrimRight(h.publicOrigin, "/")
	if origin == "" {
		scheme := "http"
		if c.Request.TLS != nil || c.GetHeader("X-Forwarded-Proto") == "https" {
			scheme = "https"
		}
		origin = scheme + "://" + c.Request.Host
	}
	url := origin + "/mcp"
	const bearer = "Bearer YOUR_TASKFLOW_TOKEN"
	headers := gin.H{"Authorization": bearer}
	c.JSON(200, gin.H{
		"claude_desktop": gin.H{"mcpServers": gin.H{"taskflow": gin.H{
			"command": "npx", "args": []string{"-y", "mcp-remote", url, "--header", "Authorization: " + bearer},
		}}},
		"claude_code": gin.H{
			"command": "claude mcp add --transport http taskflow " + url + ` --header "Authorization: ` + bearer + `"`,
		},
		"cursor": gin.H{"mcpServers": gin.H{"taskflow": gin.H{"url": url, "headers": headers}}},
		"codex":  gin.H{"mcp_servers": gin.H{"taskflow": gin.H{"url": url, "http_headers": headers}}},
	})
}
