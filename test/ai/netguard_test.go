package ai_test

import app "github.com/pluto-han/taskflow/internal/application/aiorganize"
import . "github.com/pluto-han/taskflow/internal/infra/ai"

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestGuard(t *testing.T) {
	for _, s := range []string{"http://example.org", "https://127.1.2.3", "https://[::1]", "https://[::ffff:10.0.0.1]", "https://172.20.1.1", "https://192.168.1.1", "https://[fd00::1]", "https://169.254.169.254", "https://[fe80::1]", "https://0.0.0.0", "https://[ff02::1]"} {
		if ValidateURL(s, false) != app.ErrBlocked {
			t.Error(s)
		}
	}
	if ValidateURL("http://127.0.0.1:11434/v1", true) != nil || ValidateURL("https://example.com/v1", false) != nil || ValidateURL("file:///etc", true) == nil {
		t.Fatal("scheme")
	}
	if _, e := NewHTTPClient(false).Get("https://localhost:12345"); !errors.Is(e, app.ErrBlocked) {
		t.Fatal(e)
	}
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { http.Redirect(w, r, "/again", 302) }))
	defer s.Close()
	res, e := NewHTTPClient(true).Get(s.URL)
	if e != nil {
		t.Fatal(e)
	}
	defer res.Body.Close()
	if res.StatusCode != 302 {
		t.Fatal(res.StatusCode)
	}
}
