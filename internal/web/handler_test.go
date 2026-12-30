package web

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"testing/fstest"
)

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

	h := Wrap(api, dist)

	// 1. /_health
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/_health", nil))
	if rec.Code != http.StatusOK || rec.Body.String() != "ok" {
		t.Fatalf("expected /_health 200 ok, got %d %q", rec.Code, rec.Body.String())
	}

	// 2. /api/* strips prefix and forwards to API handler
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/v1/snapshot", nil))
	if rec.Code != http.StatusOK || lastAPIPath != "/v1/snapshot" {
		t.Fatalf("expected /api/v1/snapshot -> /v1/snapshot, got %d %q", rec.Code, lastAPIPath)
	}

	// 3. /mcp passes directly to API handler
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/mcp", nil))
	if rec.Code != http.StatusOK || lastAPIPath != "/mcp" {
		t.Fatalf("expected /mcp -> /mcp, got %d %q", rec.Code, lastAPIPath)
	}

	// 4. Static hashed asset gets immutable cache header
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/assets/app-123.js", nil))
	if rec.Code != http.StatusOK || rec.Header().Get("Cache-Control") != "public, max-age=31536000, immutable" {
		t.Fatalf("unexpected asset response: code=%d cache=%q", rec.Code, rec.Header().Get("Cache-Control"))
	}

	// 5. SPA route falls back to index.html with security headers
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/workspace/settings", nil))
	if rec.Code != http.StatusOK || rec.Header().Get("Content-Security-Policy") == "" {
		t.Fatalf("expected SPA fallback 200 with CSP, got code=%d csp=%q", rec.Code, rec.Header().Get("Content-Security-Policy"))
	}
	if rec.Body.String() != "<!doctype html><html><body>TaskFlow</body></html>" {
		t.Fatalf("unexpected SPA body: %q", rec.Body.String())
	}
}
