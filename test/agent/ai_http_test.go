package agent_test

import (
	"context"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	app "github.com/pluto-han/taskflow/internal/application/aiorganize"
	ws "github.com/pluto-han/taskflow/internal/application/workspace"
	session "github.com/pluto-han/taskflow/internal/domain/session"
	ai "github.com/pluto-han/taskflow/internal/infra/ai"
	api "github.com/pluto-han/taskflow/internal/interfaces/http/aiorganize"
	middleware "github.com/pluto-han/taskflow/internal/interfaces/http/middleware"
)

type aiRepo struct {
	v     *app.Stored
	owner string
	seq   int64
}

func (r *aiRepo) Get(context.Context, string) (*app.Stored, error) { return r.v, nil }
func (r *aiRepo) Upsert(_ context.Context, user string, v app.Stored) error {
	r.owner = user
	r.v = &v
	return nil
}
func (r *aiRepo) Delete(context.Context, string) error { r.v = nil; return nil }
func (r *aiRepo) Wake(user string, seq int64)          { r.owner = user; r.seq = seq }

type httpModel struct{ app.Client }

func (httpModel) TestConnection(context.Context, app.Model) error { return nil }
func (httpModel) Chat(context.Context, app.Model, string, string, []string) (string, error) {
	return `{"tasks":[{"ref":"a","title":"A"}]}`, nil
}
func TestAIHTTP(t *testing.T) {
	r := new(aiRepo)
	store := newStore()
	router := gin.New()
	router.Use(middleware.Security(middleware.SecurityOptions{}))
	auth := func(c *gin.Context) {
		c.Request = c.Request.WithContext(middleware.WithPrincipal(c.Request.Context(), session.Principal{UserID: "user"}))
	}
	service := app.New(r, ai.Cipher{}, httpModel{ai.NewClient(false)}, false)
	api.Register(router, service.Organizer(ws.New(store)), auth, r)
	call := func(method, path, body string, status int, want string) {
		t.Helper()
		req := httptest.NewRequest(method, "/v1/ai/"+path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		router.ServeHTTP(w, req)
		if w.Code != status || !strings.Contains(w.Body.String(), want) || strings.Contains(w.Body.String(), "sensitive-key") {
			t.Fatalf("%s %d %s", path, w.Code, w.Body.String())
		}
	}
	call("PUT", "config", `{"provider":"custom","base_url":"https://example.com","text_model":"m","api_key":"sensitive-key"}`, 503, "AI_SECRET_KEY_NOT_CONFIGURED")
	call("POST", "config/test", `{"provider":"ollama","base_url":"http://127.0.0.1","text_model":"m"}`, 400, "AI_PRIVATE_NETWORK_BLOCKED")
	call("PUT", "config", `{"provider":"ollama","base_url":"https://example.com","text_model":"m"}`, 200, `"has_api_key":false`)
	if r.owner != "user" {
		t.Fatal(r.owner)
	}
	call("GET", "config", "", 200, `"private_network_allowed":false`)
	call("POST", "config/test", "{}", 200, `"ok":true`)
	call("POST", "organize", `{"images":["a","b","c","d","e"]}`, 400, "AI_INVALID_REQUEST")
	call("POST", "organize", `{"images":["data:image/png;base64,QQ=="]}`, 400, "AI_INVALID_REQUEST")
	call("POST", "organize", strings.Repeat("x", (8<<20)+1), 413, "REQUEST_TOO_LARGE")
	call("POST", "organize/apply", strings.Repeat("x", 65537), 413, "REQUEST_TOO_LARGE")
	call("POST", "organize", `{"text":"`+strings.Repeat("x", 65537)+`"}`, 200, `"ref":"a"`)
	call("POST", "organize", `{"images":["data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="]}`, 200, `"ref":"a"`)
	if r.seq != 0 || store.calls != 0 {
		t.Fatal("preview mutated")
	}
	call("POST", "organize/apply", `{"request_id":"`+ws.NewID()+`","tasks":[{"ref":"a","title":"A","after":["b"]}]}`, 200, `"created_tasks":1`)
	if r.seq != 1 || r.owner != "user" {
		t.Fatal("no wake")
	}
	call("DELETE", "config", "", 204, "")
	call("GET", "config", "", 200, `"configured":false`)
}
