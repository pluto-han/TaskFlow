package repository_test

import (
	"github.com/jackc/pgx/v5/pgxpool"
	app "github.com/pluto-han/taskflow/internal/application/aiorganize"
	repo "github.com/pluto-han/taskflow/internal/infra/persistence/aiorganize"
	"github.com/pluto-han/taskflow/migrations"
	"os"
	"reflect"
	"testing"
)

func TestPostgres(t *testing.T) {
	url := os.Getenv("AI_TEST_DATABASE_URL")
	if url == "" {
		t.Skip("set AI_TEST_DATABASE_URL")
	}
	ctx := t.Context()
	cfg, e := pgxpool.ParseConfig(url)
	if e != nil {
		t.Fatal(e)
	}
	cfg.MaxConns = 1
	p, e := pgxpool.NewWithConfig(ctx, cfg)
	if e != nil {
		t.Fatal(e)
	}
	defer p.Close()
	exec := func(sql string) {
		t.Helper()
		if _, e := p.Exec(ctx, sql); e != nil {
			t.Fatal(e)
		}
	}
	exec("CREATE TEMP TABLE users(id uuid PRIMARY KEY); INSERT INTO users VALUES ('00000000-0000-0000-0000-000000000001')")
	b, e := migrations.Files.ReadFile("000030_ai_organize_config.up.sql")
	if e != nil {
		t.Fatal(e)
	}
	exec("CREATE TEMP TABLE" + string(b[len("CREATE TABLE"):]))
	const id = "00000000-0000-0000-0000-000000000001"
	r := repo.New(p)
	s := app.Stored{Settings: app.Settings{Provider: "custom", TextModel: "t", VisionModel: "v", BaseURL: "https://example.com", ContextScope: "none"}, Ciphertext: []byte{1}, Nonce: make([]byte, 12), Hint: "masked"}
	for i := range 2 {
		if e := r.Upsert(ctx, id, s); e != nil {
			t.Fatal(e)
		}
		if got, e := r.Get(ctx, id); e != nil || !reflect.DeepEqual(got, &s) {
			t.Fatal(i, got, e)
		}
		s.TextModel = "other"
		s.Ciphertext = nil
		s.Nonce = nil
		s.Hint = ""
	}
	if e := r.Delete(ctx, id); e != nil {
		t.Fatal(e)
	}
	if got, e := r.Get(ctx, id); e != nil || got != nil {
		t.Fatal(got, e)
	}
	if e := r.Upsert(ctx, id, s); e != nil {
		t.Fatal(e)
	}
	exec("DELETE FROM pg_temp.users")
	if got, e := r.Get(ctx, id); e != nil || got != nil {
		t.Fatal(got, e)
	}
}
