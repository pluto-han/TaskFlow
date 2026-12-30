package workspace_test

import (
	"bytes"
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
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

func TestFolderPinRequestIdentity(t *testing.T) {
	repo := new(stub)
	s := app.New(repo)
	const id = "00000000-0000-4000-8000-000000000001"
	op := w.Operation{Type: "create_folder", Folder: g.Folder{ID: id, Name: "Work"}}
	if _, err := s.Mutate(t.Context(), "user", id, []w.Operation{op}); err != nil {
		t.Fatal(err)
	}
	// Retries after migration must match the pre-pinning request hash.
	const legacy = "07a32caa07926570a14007a188bbbcc8a22f948df2a12699ae05fc40eb47d040"
	if fmt.Sprintf("%x", repo.hash) != legacy {
		t.Fatalf("request hash changed: %x", repo.hash)
	}
	op.Folder.Pinned = true
	if _, err := s.Mutate(t.Context(), "user", id, []w.Operation{op}); err != nil || fmt.Sprintf("%x", repo.hash) == legacy {
		t.Fatal("pin must affect request identity", err)
	}
}

func TestInboxMoveAndPinUndo(t *testing.T) {
	a, f := task("A"), folder("F")
	alloc := func() (int64, error) { return 1, nil }
	initial, err := w.Plan(g.Board{Tasks: map[string]g.Task{}, Folders: map[string]g.Folder{}}, []w.Operation{a, f}, nil, 1, alloc)
	if err != nil || initial.After.Tasks[a.Task.ID].FolderID != "" {
		t.Fatal(initial, err)
	}
	a.Type, a.ExpectedVersion, a.Task.FolderID = "update_task", 1, app.NewID()
	if _, err = w.Plan(initial.After, []w.Operation{a}, nil, 2, alloc); !errors.Is(err, w.ErrInvalid) {
		t.Fatal("accepted missing folder", err)
	}
	a.Task.FolderID = f.Folder.ID
	f.Type, f.ExpectedVersion, f.Folder.Pinned = "update_folder", 1, true
	moved, err := w.Plan(initial.After, []w.Operation{a, f}, nil, 2, alloc)
	if err != nil || !moved.After.Folders[f.Folder.ID].Pinned || moved.After.Tasks[a.Task.ID].FolderID != f.Folder.ID {
		t.Fatal(moved, err)
	}
	undo, err := w.Plan(moved.After, nil, &moved, 3, alloc)
	got, project := undo.After.Tasks[a.Task.ID], undo.After.Folders[f.Folder.ID]
	if err != nil || got.Version != 3 || got.FolderID != "" || project.Version != 3 || project.Pinned {
		t.Fatal(undo, err)
	}
}

func TestTaskPriorityRequestIdentity(t *testing.T) {
	repo := new(stub)
	s := app.New(repo)
	op := task("A")
	id := app.NewID()
	seen := map[string]bool{}
	for _, priority := range []string{"", "low", "medium", "high"} {
		op.Task.Priority = priority
		b, err := s.Mutate(t.Context(), "user", id, []w.Operation{op})
		if err != nil || b.Effects.After.Tasks[op.Task.ID].Priority != priority || seen[string(repo.hash)] {
			t.Fatalf("priority %q: batch=%+v hash=%x err=%v", priority, b, repo.hash, err)
		}
		seen[string(repo.hash)] = true
	}
	for _, priority := range []string{"urgent", "HIGH", " low"} {
		op.Task.Priority = priority
		if _, err := s.Mutate(t.Context(), "user", id, []w.Operation{op}); !errors.Is(err, w.ErrInvalidPriority) {
			t.Fatalf("priority %q: %v", priority, err)
		}
	}
}

func TestTaskTimeboxing(t *testing.T) {
	repo := new(stub)
	s := app.New(repo)
	op := task("Plan")
	id := app.NewID()
	seen := map[string]bool{}
	for _, tc := range []struct {
		estimate        *int
		date            string
		start, duration *int
		valid           bool
	}{
		{nil, "", nil, nil, true},
		{new(1), "", nil, nil, true},
		{nil, "2028-02-29", nil, nil, true},
		{nil, "2026-02-29", nil, nil, false},
		{nil, "2028-02-29", new(0), new(1440), true},
		{new(1440), "2026-12-29", new(1439), new(1), true},
		{new(0), "", nil, nil, false},
		{new(1441), "", nil, nil, false},
		{nil, "", new(0), new(1), false},
		{nil, "2026-12-29", nil, new(1), false},
		{nil, "2026-12-29", new(0), nil, false},
		{nil, "2026-02-29", new(0), new(1), false},
		{nil, "2026-1-01", new(0), new(1), false},
		{nil, "2026-12-29", new(-1), new(1), false},
		{nil, "2026-12-29", new(1440), new(1), false},
		{nil, "2026-12-29", new(0), new(0), false},
		{nil, "2026-12-29", new(0), new(1441), false},
	} {
		op.Task.EstimateMin, op.Task.ScheduledDate = tc.estimate, tc.date
		op.Task.ScheduledStartMin, op.Task.ScheduledDurationMin = tc.start, tc.duration
		_, err := s.Mutate(t.Context(), "user", id, []w.Operation{op})
		if !tc.valid {
			if !errors.Is(err, w.ErrInvalidTimeboxing) {
				t.Errorf("expected invalid timeboxing for %+v, got %v", tc, err)
			}
			continue
		}
		if err != nil || seen[string(repo.hash)] {
			t.Fatalf("unexpected result for %+v: hash=%x err=%v", tc, repo.hash, err)
		}
		seen[string(repo.hash)] = true
	}
}

func TestWorkspacePrefsBounds(t *testing.T) {
	for _, bounds := range [][3]int{{0, 1, 15}, {1439, 1440, 480}, {0, 1440, 60}} {
		p := g.DefaultWorkspacePrefs()
		p.WorkStartMin, p.WorkEndMin, p.DefaultDurationMin = bounds[0], bounds[1], bounds[2]
		p.WeekStart, p.TimeFormat, p.ListDensity, p.RightPanelDefault = "sunday", "12h", "compact", "collapsed"
		e, err := w.Plan(g.Board{}, []w.Operation{{Type: "set_prefs", Prefs: &p}}, nil, 1, nil)
		if err != nil || *e.Before.Prefs != g.DefaultWorkspacePrefs() || *e.After.Prefs != p {
			t.Fatal(e, err)
		}
		p.WorkEndMin = p.WorkStartMin
		if _, err := w.Plan(g.Board{}, []w.Operation{{Type: "set_prefs", Prefs: &p}}, nil, 1, nil); !errors.Is(err, w.ErrInvalidPrefs) {
			t.Fatal(err)
		}
	}
}

func TestBlockMetadata(t *testing.T) {
	s := app.New(new(stub))
	op := task("Review")
	op.Task.Paused, op.Task.BlockNote, op.Task.BlockedAt = true, "Awaiting review", 123
	batch := mustApply(t, s, "user", op)
	if got := batch.Effects.After.Tasks[op.Task.ID]; got.BlockNote != op.Task.BlockNote || got.BlockedAt != 123 {
		t.Fatal(got)
	}
	resume := op
	resume.Type = "update_task"
	resume.Task.Paused = false
	batch = mustApply(t, s, "user", op, resume)
	if got := batch.Effects.After.Tasks[op.Task.ID]; got.BlockNote != "" || got.BlockedAt != 0 || got.Paused {
		t.Fatal(got)
	}
	for _, bad := range []g.Task{{BlockedAt: -1}, {BlockNote: "bad\x00note"}} {
		op.Task.BlockedAt, op.Task.BlockNote = bad.BlockedAt, bad.BlockNote
		if _, err := s.Mutate(t.Context(), "user", app.NewID(), []w.Operation{op}); !errors.Is(err, w.ErrInvalid) {
			t.Fatal(err)
		}
	}
}
