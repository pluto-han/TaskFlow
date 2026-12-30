package agent_test

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	a "github.com/pluto-han/taskflow/internal/application/agenttools"
	app "github.com/pluto-han/taskflow/internal/application/workspace"
	domainsession "github.com/pluto-han/taskflow/internal/domain/session"
	w "github.com/pluto-han/taskflow/internal/domain/workspace"
	agent "github.com/pluto-han/taskflow/internal/interfaces/http/agent"
	middleware "github.com/pluto-han/taskflow/internal/interfaces/http/middleware"
	session "github.com/pluto-han/taskflow/internal/interfaces/http/session"
)

type agentStore struct{ *store }

func (s agentStore) AuthenticateToken(_ context.Context, hash []byte, _ int64) (w.Token, error) {
	for _, scope := range []string{"read", "write"} {
		if sha256.Sum256([]byte("tf_"+scope)) == [32]byte(hash) {
			return w.Token{UserID: "user", Name: "Claude Code", Scope: scope}, nil
		}
	}
	return w.Token{}, w.ErrUnauthorized
}

type wakeSpy struct {
	user  string
	seq   int64
	calls int
}

func (s *wakeSpy) Wake(user string, seq int64) { s.user, s.seq = user, seq; s.calls++ }

func agentHandler(origin string) (*agent.Handler, *store, *wakeSpy) {
	s, spy := newStore(), &wakeSpy{}
	ws := app.New(agentStore{s})
	return agent.New(ws, a.New(ws), spy, origin), s, spy
}

func send(t *testing.T, r *gin.Engine, method, path, token, cookie, body string, status int) string {
	t.Helper()
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	if cookie != "" {
		req.Header.Set("Cookie", cookie)
	}
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)
	if rec.Code != status {
		t.Fatalf("%s %s: got %d, want %d: %s", method, path, rec.Code, status, rec.Body)
	}
	return rec.Body.String()
}

func decoded(t *testing.T, body string) object {
	t.Helper()
	var result object
	if err := json.Unmarshal([]byte(body), &result); err != nil {
		t.Fatal(err)
	}
	return result
}

func TestHTTPTools(t *testing.T) {
	r := gin.New()
	h, s, spy := agentHandler("https://tasks.example/")
	h.RegisterTools(r, nil)
	list := decoded(t, send(t, r, "GET", "/v1/tools", "tf_read", "", "", 200))["tools"].([]any)
	if len(list) != 20 {
		t.Fatal(len(list))
	}
	for _, item := range list {
		tool := item.(object)
		if tool["read_only"] != (tool["kind"] == "read") || tool["destructive"] != (tool["name"] == "delete") || tool["input_schema"] == nil {
			t.Fatal(tool)
		}
	}
	send(t, r, "POST", "/v1/tools/next", "tf_read", "", "", 200)
	for name, args := range map[string]string{"add": `{"title":"Test"}`, "apply": `{"dry_run":true}`} {
		body := send(t, r, "POST", "/v1/tools/"+name, "tf_read", "", args, 403)
		if decoded(t, body)["error"].(object)["code"] != "READ_ONLY_TOKEN" {
			t.Fatal(body)
		}
	}
	body := send(t, r, "GET", "/v1/tools", "tf_read", "other=a; "+session.SecureCookieName+"=x", "", 400)
	if decoded(t, body)["error"].(object)["code"] != "AMBIGUOUS_CREDENTIALS" {
		t.Fatal(body)
	}
	send(t, r, "GET", "/v1/tools", "tf_invalid", "", "", 401)
	send(t, r, "GET", "/v1/tools", "", "", "", 401)
	send(t, r, "POST", "/v1/tools/unknown", "tf_write", "", "", 404)
	send(t, r, "POST", "/v1/tools/show", "tf_read", "", `{"task":"#99"}`, 404)
	send(t, r, "POST", "/v1/tools/apply", "tf_write", "", `{"tasks":[{"title":"preview"}],"dry_run":true}`, 200)
	if spy.calls != 0 || s.calls != 0 {
		t.Fatal("unexpected write or wake")
	}
	out := decoded(t, send(t, r, "POST", "/v1/tools/add", "tf_write", "", `{"title":"Test"}`, 200))
	if out["seq"] != float64(1) || out["data"] == nil || out["text"] == nil || *spy != (wakeSpy{"user", 1, 1}) || s.batches[0].Actor != "Claude Code" {
		t.Fatal(out, spy)
	}
	config := send(t, r, "GET", "/v1/mcp/config", "tf_read", "", "", 200)
	if strings.Contains(config, "tf_") {
		t.Fatal("token in config")
	}
	snippets := decoded(t, config)
	for _, key := range []string{"claude_desktop", "claude_code", "cursor", "codex"} {
		raw, _ := json.Marshal(snippets[key])
		if !strings.Contains(string(raw), "Bearer YOUR_TASKFLOW_TOKEN") || !strings.Contains(string(raw), "https://tasks.example/mcp") {
			t.Fatal(key, string(raw))
		}
	}
	wantCmd := `claude mcp add --transport http taskflow https://tasks.example/mcp --header "Authorization: Bearer YOUR_TASKFLOW_TOKEN"`
	if got := snippets["claude_code"].(object)["command"]; got != wantCmd {
		t.Fatalf("claude_code command = %v, want %s", got, wantCmd)
	}
}

func TestHTTPToolsSession(t *testing.T) {
	r := gin.New()
	h, s, spy := agentHandler("")
	h.RegisterTools(r, func(c *gin.Context) {
		if c.GetHeader("Cookie") == "" {
			c.AbortWithStatus(403)
			return
		}
		c.Request = c.Request.WithContext(middleware.WithPrincipal(c.Request.Context(), domainsession.Principal{UserID: "browser"}))
		c.Next()
	})
	send(t, r, "POST", "/v1/tools/add", "", "", "", 403)
	send(t, r, "POST", "/v1/tools/add", "", session.DevelopmentCookieName+"=x", `{"title":"Test"}`, 200)
	if spy.user != "browser" || s.batches[0].Actor != "" {
		t.Fatal(spy, s.batches)
	}
}
