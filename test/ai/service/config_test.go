package service_test

import (
	"bytes"
	"context"
	"encoding/json"
	"testing"

	app "github.com/pluto-han/taskflow/internal/application/aiorganize"
	ai "github.com/pluto-han/taskflow/internal/infra/ai"
)

type repo struct{ v *app.Stored }

func (r *repo) Get(context.Context, string) (*app.Stored, error) { return r.v, nil }

func (r *repo) Upsert(_ context.Context, _ string, v app.Stored) error { r.v = &v; return nil }

func (r *repo) Delete(context.Context, string) error { r.v = nil; return nil }

type client struct {
	app.Client
	key string
}

func (c *client) TestConnection(_ context.Context, m app.Model) error { c.key = m.APIKey; return nil }

func TestSettings(t *testing.T) {
	ctx := t.Context()
	r := new(repo)
	c := &client{Client: ai.NewClient(false)}
	key := "secret-key"
	in := app.Input{Settings: app.Defaults(), APIKey: &key}
	in.Provider = "deepseek"
	in.BaseURL = "https://example.com"
	in.TextModel = "test"
	s := app.New(r, ai.Cipher{}, c, false)
	if _, e := s.Save(ctx, "u", in); e != app.ErrNoKey || r.v != nil {
		t.Fatal(e)
	}
	if _, e := s.TestConnection(ctx, "u", in); e != nil || c.key != key || r.v != nil {
		t.Fatal("probe must not persist credentials", e)
	}
	cipher, _ := ai.NewCipher(make([]byte, 32))
	s = app.New(r, cipher, c, false)
	if _, e := s.Save(ctx, "u", in); e != nil {
		t.Fatal(e)
	}
	v, e := s.Get(ctx, "u")
	raw, _ := json.Marshal(v)
	if e != nil || !v.HasAPIKey || v.Hint != "••••-key" || bytes.Contains(raw, []byte(key)) || bytes.Contains(r.v.Ciphertext, []byte(key)) {
		t.Fatal("unsafe config")
	}
	in.APIKey = nil
	if p, e := s.TestConnection(ctx, "u", in); e != nil || !p.OK || c.key != key {
		t.Fatal(e)
	}
	in.BaseURL = "https://other.example"
	if _, e := s.TestConnection(ctx, "u", in); e != app.ErrInvalid {
		t.Fatal("credential reuse")
	}
	if e := s.Delete(ctx, "u"); e != nil || r.v != nil {
		t.Fatal(e)
	}
	in.Provider = "ollama"
	in.BaseURL = "http://localhost:11434"
	if _, e := s.TestConnection(ctx, "u", in); e != app.ErrBlocked {
		t.Fatal(e)
	}
	s = app.New(r, ai.Cipher{}, ai.NewClient(true), true)
	if v, e := s.Save(ctx, "u", in); e != nil || !v.Private || v.HasAPIKey {
		t.Fatal(e)
	}
}
