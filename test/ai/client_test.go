package ai_test

import (
	"encoding/json"
	app "github.com/pluto-han/taskflow/internal/application/aiorganize"
	ai "github.com/pluto-han/taskflow/internal/infra/ai"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestChat(t *testing.T) {
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1/chat/completions" || r.Method != "POST" {
			t.Error(r.URL)
		}
		if r.Header.Get("Authorization") != "Bearer key" {
			w.WriteHeader(401)
			return
		}
		var p struct {
			Model    string
			Messages []struct{ Content any }
		}
		if e := json.NewDecoder(r.Body).Decode(&p); e != nil {
			t.Error(e)
		}
		if len(p.Messages) == 2 {
			switch v := p.Messages[1].Content.(type) {
			case string:
				if p.Model != "text" || v != "notes" {
					t.Error(p)
				}
			case []any:
				if p.Model != "vision" || len(v) != 3 {
					t.Error(p)
				}
			default:
				t.Error(p)
			}
		}
		io.WriteString(w, `{"choices":[{"message":{"content":"ok"}}]}`)
	}))
	defer s.Close()
	c := ai.NewClient(true)
	m := app.Model{BaseURL: s.URL + "/v1/", TextModel: "text", VisionModel: "vision", APIKey: "key"}
	for _, images := range [][]string{nil, {"data:image/png;base64,QQ==", "data:image/png;base64,Qg=="}} {
		if v, e := c.Chat(t.Context(), m, "system", "notes", images); e != nil || v != "ok" {
			t.Fatal(e)
		}
	}
	if e := c.TestConnection(t.Context(), m); e != nil {
		t.Fatal(e)
	}
	m.APIKey = ""
	if e := c.TestConnection(t.Context(), m); e != app.ErrAuth {
		t.Fatal(e)
	}
}
