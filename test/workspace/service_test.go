package workspace_test

import (
	"bytes"
	"context"
	"crypto/sha256"
	"errors"
	"strings"
	"testing"
	"time"

	app "github.com/pluto-han/taskflow/internal/application/workspace"
	g "github.com/pluto-han/taskflow/internal/domain/graph"
	w "github.com/pluto-han/taskflow/internal/domain/workspace"
)

type stub struct {
	w.Repository
	hash  []byte
	token w.Token
}

func (s *stub) CreateToken(_ context.Context, t w.Token, hash []byte) error {
	s.hash = hash
	s.token = t
	return nil
}

func (s *stub) AuthenticateToken(_ context.Context, h []byte, _ int64) (w.Token, error) {
	if !bytes.Equal(h, s.hash) {
		return w.Token{}, w.ErrUnauthorized
	}
	return s.token, nil
}

func (s *stub) Apply(_ context.Context, _ string, r w.Request, h []byte) (w.Batch, error) {
	s.hash = h
	e, err := w.Plan(g.Board{Tasks: map[string]g.Task{}, Folders: map[string]g.Folder{}, NextOrder: map[string]string{}, Timezone: "UTC"}, r.Ops, nil, 1, func() (int64, error) { return 1, nil })
	return w.Batch{Effects: e}, err
}

func TestService(t *testing.T) {
	repo := new(stub)
	s := app.New(repo)
	ctx := t.Context()
	_, secret, err := s.CreateToken(ctx, "user", "cli", "read", nil)
	h := sha256.Sum256([]byte(secret))
	if err != nil || !strings.HasPrefix(secret, "tf_") || !bytes.Equal(h[:], repo.hash) {
		t.Fatal("token hashing")
	}
	if _, err = s.Authenticate(ctx, secret, true); !errors.Is(err, w.ErrReadOnlyToken) {
		t.Fatal(err)
	}
	id := app.NewID()
	b, err := s.ExamplePlan(ctx, "user", id)
	if err != nil {
		t.Fatal(err)
	}
	view, err := b.Effects.After.Now(time.Now())
	if err != nil || len(view.NextTasks) != 1 {
		t.Fatal(view, err)
	}
	hash := repo.hash
	if _, err = s.ExamplePlan(ctx, "user", id); err != nil || !bytes.Equal(hash, repo.hash) {
		t.Fatal("unstable example")
	}
	if _, err = s.Mutate(ctx, "user", id, []w.Operation{{Type: "set_timezone", Timezone: "Mars"}}); !errors.Is(err, w.ErrInvalid) {
		t.Fatal(err)
	}
}
