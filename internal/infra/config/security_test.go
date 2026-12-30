package infraconfig

import "testing"

func TestSecuritySelfhostMode(t *testing.T) {
	cfg := Config{
		Environment: "selfhost",
		HTTPAddr:    "0.0.0.0:8080",
		DatabaseURL: "postgres://taskflow:secret@postgres:5432/taskflow?sslmode=disable",
	}
	opts, err := cfg.Security()
	if err != nil {
		t.Fatalf("expected selfhost defaults to succeed, got %v", err)
	}
	if !opts.Selfhost || opts.Production {
		t.Fatalf("expected Selfhost=true Production=false, got %+v", opts)
	}
	if opts.PublicOrigin != "http://localhost:8080" {
		t.Fatalf("expected default selfhost origin http://localhost:8080, got %q", opts.PublicOrigin)
	}

	// LAN IP HTTP origin (NAS) and HTTPS origin (reverse proxy) are both accepted.
	for _, origin := range []string{"http://192.168.1.50:8080", "https://tasks.example.com"} {
		cfg.PublicOrigin = origin
		opts, err = cfg.Security()
		if err != nil {
			t.Fatalf("expected selfhost origin %q to succeed, got %v", origin, err)
		}
		if opts.PublicOrigin != origin {
			t.Fatalf("expected PublicOrigin=%q, got %q", origin, opts.PublicOrigin)
		}
	}

	// Reject malformed origin with path even in selfhost mode.
	cfg.PublicOrigin = "https://tasks.example.com/subpath"
	if _, err := cfg.Security(); err == nil {
		t.Fatal("expected origin with path to fail")
	}
}

func TestSecurityProductionInvariantsUnchanged(t *testing.T) {
	cfg := Config{
		Environment:  "production",
		HTTPAddr:     "0.0.0.0:9090",
		PublicOrigin: "http://localhost:8080",
		DatabaseURL:  "postgres://taskflow:secret@postgres:5432/taskflow?sslmode=disable",
	}
	if _, err := cfg.Security(); err == nil {
		t.Fatal("expected production mode to reject non-HTTPS origin")
	}
}
