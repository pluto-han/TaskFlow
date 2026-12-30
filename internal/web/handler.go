package web

import (
	"io/fs"
	"net/http"
	"path"
	"strings"
)

const webCSP = "default-src 'self'; script-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; worker-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"

var directAPIPrefixes = []string{
	"/mcp",
	"/health/",
	"/v1/",
	"/auth/",
	"/tasks",
	"/projects",
	"/recurrences",
	"/integrations/",
	"/invitations/",
}

func isDirectAPIPath(p string) bool {
	for _, prefix := range directAPIPrefixes {
		if strings.HasSuffix(prefix, "/") {
			if strings.HasPrefix(p, prefix) {
				return true
			}
		} else if p == prefix || strings.HasPrefix(p, prefix+"/") {
			return true
		}
	}
	return false
}

func writeWebHeaders(w http.ResponseWriter) {
	h := w.Header()
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("X-Frame-Options", "DENY")
	h.Set("Referrer-Policy", "no-referrer")
	h.Set("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
	h.Set("Content-Security-Policy", webCSP)
}

// Wrap serves the embedded SPA alongside the Go API when dist is non-nil.
// Requests under /api/* have the /api prefix stripped before reaching apiHandler.
func Wrap(apiHandler http.Handler, dist fs.FS) http.Handler {
	if dist == nil {
		return apiHandler
	}
	fileServer := http.FileServer(http.FS(dist))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		p := r.URL.Path

		if p == "/_health" && (r.Method == http.MethodGet || r.Method == http.MethodHead) {
			w.Header().Set("Content-Type", "text/plain; charset=utf-8")
			w.WriteHeader(http.StatusOK)
			if r.Method == http.MethodGet {
				_, _ = w.Write([]byte("ok"))
			}
			return
		}

		if strings.HasPrefix(p, "/api/") {
			clone := r.Clone(r.Context())
			urlCopy := *r.URL
			urlCopy.Path = strings.TrimPrefix(p, "/api")
			if urlCopy.RawPath != "" {
				urlCopy.RawPath = strings.TrimPrefix(urlCopy.RawPath, "/api")
			}
			clone.URL = &urlCopy
			apiHandler.ServeHTTP(w, clone)
			return
		}

		if isDirectAPIPath(p) {
			apiHandler.ServeHTTP(w, r)
			return
		}

		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			apiHandler.ServeHTTP(w, r)
			return
		}

		writeWebHeaders(w)
		clean := strings.TrimPrefix(path.Clean("/"+p), "/")
		if clean != "" {
			if info, err := fs.Stat(dist, clean); err == nil && !info.IsDir() {
				if strings.HasPrefix(clean, "assets/") {
					w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
				}
				fileServer.ServeHTTP(w, r)
				return
			}
		}

		// SPA fallback: serve index.html for client-side routes.
		w.Header().Set("Cache-Control", "no-cache")
		raw, err := fs.ReadFile(dist, "index.html")
		if err != nil {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.WriteHeader(http.StatusOK)
		if r.Method == http.MethodGet {
			_, _ = w.Write(raw)
		}
	})
}
