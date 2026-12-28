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
	return w.Batch{Effects: e, Actor: r.Actor}, err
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
	if tok, err := s.AuthenticateIdentity(ctx, secret); err != nil || tok != repo.token {
		t.Fatal(tok, err)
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

func TestMutationActorAndVersion(t *testing.T) {
	repo := new(stub)
	s := app.New(repo)
	ctx := t.Context()
	id := app.NewID()
	ops := []w.Operation{task("A")}
	name := strings.Repeat("界", 64)
	b, err := s.MutateAs(ctx, "user", "  "+name+"! ", id, ops)
	if err != nil || b.Actor != name {
		t.Fatal(b.Actor, err)
	}
	hash := repo.hash
	b, err = s.MutateAs(ctx, "user", " renamed ", id, ops)
	if err != nil || b.Actor != "renamed" || !bytes.Equal(hash, repo.hash) {
		t.Fatal("actor changed request identity", b.Actor, err)
	}

	for _, create := range []w.Operation{task("A"), folder("F")} {
		update := create
		update.Type = strings.Replace(create.Type, "create", "update", 1)
		update.ExpectedVersion = 1
		if _, err := s.Mutate(ctx, "user", app.NewID(), []w.Operation{create, update}); err != nil {
			t.Fatal(update.Type, err)
		}
		update.ExpectedVersion++
		if _, err := s.Mutate(ctx, "user", app.NewID(), []w.Operation{create, update}); !errors.Is(err, w.ErrConflict) {
			t.Fatal(update.Type, err)
		}
	}
}

func TestCompletedAtTransitions(t *testing.T) {
	board := g.Board{
		Tasks:     map[string]g.Task{},
		Folders:   map[string]g.Folder{},
		NextOrder: map[string]string{},
		Timezone:  "UTC",
	}
	nextNum := int64(1)
	alloc := func() (int64, error) {
		n := nextNum
		nextNum++
		return n, nil
	}
	applyEffects := func(eff w.Effects) {
		for id := range eff.Before.Tasks {
			delete(board.Tasks, id)
		}
		for id, task := range eff.After.Tasks {
			board.Tasks[id] = task
		}
	}

	id := app.NewID()
	eff, err := w.Plan(board, []w.Operation{{
		Type: "create_task",
		Task: g.Task{ID: id, Title: "Ship", Status: "open", CompletedAt: 999},
	}}, nil, 100, alloc)
	if err != nil {
		t.Fatal(err)
	}
	applyEffects(eff)
	if got := board.Tasks[id].CompletedAt; got != 0 {
		t.Fatalf("open task kept spoofed completed_at: %d", got)
	}

	cur := board.Tasks[id]
	cur.Status = "done"
	eff, err = w.Plan(board, []w.Operation{{Type: "update_task", Task: cur}}, nil, 200, alloc)
	if err != nil {
		t.Fatal(err)
	}
	applyEffects(eff)
	if got := board.Tasks[id].CompletedAt; got != 200 {
		t.Fatalf("expected completed_at=200 on done, got %d", got)
	}

	cur = board.Tasks[id]
	cur.Title = "Ship v1"
	cur.CompletedAt = 0
	eff, err = w.Plan(board, []w.Operation{{Type: "update_task", Task: cur}}, nil, 300, alloc)
	if err != nil {
		t.Fatal(err)
	}
	applyEffects(eff)
	if got := board.Tasks[id].CompletedAt; got != 200 {
		t.Fatalf("expected completed_at preserved at 200, got %d", got)
	}

	cur = board.Tasks[id]
	cur.Status = "open"
	reopenEff, err := w.Plan(board, []w.Operation{{Type: "update_task", Task: cur}}, nil, 400, alloc)
	if err != nil {
		t.Fatal(err)
	}
	applyEffects(reopenEff)
	if got := board.Tasks[id].CompletedAt; got != 0 {
		t.Fatalf("expected completed_at=0 on reopen, got %d", got)
	}

	undoEff, err := w.Plan(board, nil, &reopenEff, 450, alloc)
	if err != nil {
		t.Fatal(err)
	}
	applyEffects(undoEff)
	if got := board.Tasks[id].CompletedAt; got != 200 {
		t.Fatalf("expected undo of reopen to restore completed_at=200, got %d", got)
	}

	cur = board.Tasks[id]
	cur.Status = "dropped"
	eff, err = w.Plan(board, []w.Operation{{Type: "update_task", Task: cur}}, nil, 500, alloc)
	if err != nil {
		t.Fatal(err)
	}
	applyEffects(eff)
	if got := board.Tasks[id].CompletedAt; got != 500 {
		t.Fatalf("expected completed_at=500 on done->dropped, got %d", got)
	}

	directID := app.NewID()
	eff, err = w.Plan(board, []w.Operation{{
		Type: "create_task",
		Task: g.Task{ID: directID, Title: "Already done", Status: "done"},
	}}, nil, 600, alloc)
	if err != nil {
		t.Fatal(err)
	}
	applyEffects(eff)
	if got := board.Tasks[directID].CompletedAt; got != 600 {
		t.Fatalf("expected completed_at=600 when created as done, got %d", got)
	}
}
