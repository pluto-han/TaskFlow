package workspace_test

import (
	app "github.com/pluto-han/taskflow/internal/application/account"
	w "github.com/pluto-han/taskflow/internal/application/workspace"
	a "github.com/pluto-han/taskflow/internal/domain/account"
	pg "github.com/pluto-han/taskflow/internal/infra/persistence/account"
	"testing"
)

func TestAccountHandles(t *testing.T) {
	pool, _ := database(t)
	ctx := t.Context()
	repo := pg.New(pool)
	s := app.New(repo, nil)
	prefix := "alex" + w.NewID()[:8]
	var ids []string
	for _, domain := range []string{"a.test", "b.test"} {
		id := w.NewID()
		u, err := repo.Create(ctx, &a.User{ID: id, Email: prefix + "@" + domain, PasswordHash: "test"})
		if err != nil {
			t.Fatal(err)
		}
		defer pool.Exec(ctx, "DELETE FROM users WHERE id=$1", id)
		if !a.ValidHandle(u.Handle) {
			t.Fatal(u.Handle)
		}
		ids = append(ids, id)
	}
	if err := s.UpdateHandle(ctx, ids[1], prefix); err != a.ErrHandleTaken {
		t.Fatal(err)
	}
	if err := s.UpdateHandle(ctx, ids[1], prefix+"_new"); err != nil {
		t.Fatal(err)
	}
	if h, err := s.Handle(ctx, ids[1]); err != nil || h != prefix+"_new" {
		t.Fatal(h, err)
	}
}
