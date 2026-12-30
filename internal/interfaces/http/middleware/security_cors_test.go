package interfaceshttpmiddleware

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
)

func TestCORSAllowlistMiddleware(t *testing.T) {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	r.Use(Security(SecurityOptions{
		PublicOrigin:       "https://selfhost.example.com",
		CORSAllowedOrigins: []string{"https://app.taskflow.dev"},
	}))
	r.GET("/v1/snapshot", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"ok": true})
	})

	// 1. Preflight from allowlisted origin returns 204 with exact origin and no credentials header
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

	// 2. Actual GET from allowlisted origin succeeds with ACAO + Vary
	req = httptest.NewRequest(http.MethodGet, "/v1/snapshot", nil)
	req.Header.Set("Origin", "https://app.taskflow.dev")
	rec = httptest.NewRecorder()
	r.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 for allowed CORS GET, got %d", rec.Code)
	}
	if rec.Header().Get("Access-Control-Allow-Origin") != "https://app.taskflow.dev" {
		t.Fatalf("unexpected ACAO header on GET: %q", rec.Header().Get("Access-Control-Allow-Origin"))
	}

	// 3. Disallowed third-party origin is rejected with 403 and no ACAO header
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
