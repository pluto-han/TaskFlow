package httpapi_test

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"testing/fstest"

	"github.com/gin-gonic/gin"
	interfaceshttpmiddleware "github.com/pluto-han/taskflow/internal/interfaces/http/middleware"
	interfaceshttpweb "github.com/pluto-han/taskflow/internal/interfaces/http/web"
)

func TestCORSAllowlistMiddleware(t *testing.T) {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	r.Use(interfaceshttpmiddleware.Security(interfaceshttpmiddleware.SecurityOptions{
		PublicOrigin:       "https://selfhost.example.com",
		CORSAllowedOrigins: []string{"https://app.taskflow.dev"},
	}))
	r.GET("/v1/snapshot", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"ok": true})
	})

	req := httptest.NewRequest(http.MethodOptions, "/v1/snapshot", nil)
	req.Header.Set("Origin", "https://app.taskflow.dev")
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)
	if rec.Code != http.StatusNoContent {
		t.Fatalf("expected 204 for allowed preflight, got %d", rec.Code)
	}
	if rec.Header().Get("Access-Control-Allow-Origin") != "https://app.taskflow.dev" {
		t.Fatalf("unexpected ACAO header: %q", rec.Header().Get("Access-Control-Allow-Origin"))
	}
	if rec.Header().Get("Access-Control-Allow-Credentials") != "" {
		t.Fatal("must not set Access-Control-Allow-Credentials for cross-origin bearer clients")
	}

	req = httptest.NewRequest(http.MethodGet, "/v1/snapshot", nil)
	req.Header.Set("Origin", "https://evil.example.org")
	rec = httptest.NewRecorder()
	r.ServeHTTP(rec, req)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for disallowed origin, got %d", rec.Code)
	}
	if rec.Header().Get("Access-Control-Allow-Origin") != "" {
		t.Fatalf("disallowed origin must not receive ACAO header, got %q", rec.Header().Get("Access-Control-Allow-Origin"))
	}
}

func TestWrapEmbeddedSPAAndAPIPrefix(t *testing.T) {
	dist := fstest.MapFS{
		"index.html":        &fstest.MapFile{Data: []byte("<!doctype html><html><body>TaskFlow</body></html>")},
		"assets/app-123.js": &fstest.MapFile{Data: []byte("console.log('ok');")},
	}
	var lastAPIPath string
	api := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		lastAPIPath = r.URL.Path
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("api:" + r.URL.Path))
	})

	h := interfaceshttpweb.Wrap(api, dist)

	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/_health", nil))
	if rec.Code != http.StatusOK || rec.Body.String() != "ok" {
		t.Fatalf("expected /_health 200 ok, got %d %q", rec.Code, rec.Body.String())
	}

	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/v1/snapshot", nil))
	if rec.Code != http.StatusOK || lastAPIPath != "/v1/snapshot" {
		t.Fatalf("expected /api/v1/snapshot -> /v1/snapshot, got %d %q", rec.Code, lastAPIPath)
	}

	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/workspace/settings", nil))
	if rec.Code != http.StatusOK || rec.Header().Get("Content-Security-Policy") == "" {
		t.Fatalf("expected SPA fallback 200 with CSP, got code=%d csp=%q", rec.Code, rec.Header().Get("Content-Security-Policy"))
	}
}
