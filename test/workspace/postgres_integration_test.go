package workspace_test

import (
	"context"
	"errors"
	"fmt"
	"os"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	app "github.com/pluto-han/taskflow/internal/application/workspace"
	g "github.com/pluto-han/taskflow/internal/domain/graph"
	w "github.com/pluto-han/taskflow/internal/domain/workspace"
	pg "github.com/pluto-han/taskflow/internal/infra/persistence/workspace"
	"github.com/pluto-han/taskflow/test/support/testdb"
)

func database(t *testing.T) (*pgxpool.Pool, *app.Service) {
	t.Helper()
	url := os.Getenv("TASKFLOW_WORKSPACE_TEST_DATABASE_URL")
	if url == "" {
		t.Skip("requires disposable workspace database")
	}
	cfg, err := pgxpool.ParseConfig(url)
	if err != nil || cfg.ConnConfig.Database != "taskflow_lesson48_test" {
		t.Fatal("requires disposable workspace test database")
	}
	testdb.Verify(t, cfg)
	pool, err := pgxpool.NewWithConfig(t.Context(), cfg)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	return pool, app.New(pg.New(pool))
}

func user(t *testing.T, p *pgxpool.Pool) string {
	t.Helper()
	id := app.NewID()
	_, err := p.Exec(t.Context(), "INSERT INTO users(id,email,password_hash) VALUES($1,$2,'test')", id, id+"@example.com")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if _, err := p.Exec(context.Background(), "DELETE FROM users WHERE id=$1", id); err != nil {
			t.Error(err)
		}
	})
	return id
}

func task(title string) w.Operation {
	return w.Operation{Type: "create_task", Task: g.Task{ID: app.NewID(), Title: title}}
}

func folder(name string) w.Operation {
	return w.Operation{Type: "create_folder", Folder: g.Folder{ID: app.NewID(), Name: name}}
}

func edge(a, b string) w.Operation {
	return w.Operation{Type: "add_dependency", Edge: g.Edge{BeforeID: a, AfterID: b}}
}

func mustApply(t *testing.T, s *app.Service, u string, ops ...w.Operation) w.Batch {
	t.Helper()
	b, err := s.Mutate(t.Context(), u, app.NewID(), ops)
	if err != nil {
		t.Fatal(err)
	}
	return b
}

type result struct {
	b   w.Batch
	err error
}

func concurrent(t *testing.T, s *app.Service, u string, ids [2]string, ops [2]w.Operation) (result, result) {
	t.Helper()
	start := make(chan struct{})
	done := make(chan result, 2)
	for i := range 2 {
		go func() {
			<-start
			b, err := s.Mutate(t.Context(), u, ids[i], []w.Operation{ops[i]})
			done <- result{b, err}
		}()
	}
	close(start)
	a, b := <-done, <-done
	if a.err != nil {
		a, b = b, a
	}
	if a.err != nil {
		t.Fatalf("both failed: %v, %v", a.err, b.err)
	}
	return a, b
}

func TestConcurrency(t *testing.T) {
	p, s := database(t)
	u := user(t, p)
	ctx := t.Context()
	a, b := task("A"), task("B")
	f, h := folder("F"), folder("H")
	first := mustApply(t, s, u, a, b, f, h)
	if first.Effects.After.Tasks[b.Task.ID].Number != 2 {
		t.Fatal("number allocation")
	}
	ids := func() [2]string { return [2]string{app.NewID(), app.NewID()} }
	_, bad := concurrent(t, s, u, ids(), [2]w.Operation{edge(a.Task.ID, b.Task.ID), edge(b.Task.ID, a.Task.ID)})
	var cycle *w.CycleError
	if !errors.As(bad.err, &cycle) || len(cycle.Path) != 2 {
		t.Fatal(bad.err)
	}
	f.Type, h.Type = "update_folder", "update_folder"
	f.Folder.ParentID = h.Folder.ID
	h.Folder.ParentID = f.Folder.ID
	_, bad = concurrent(t, s, u, ids(), [2]w.Operation{f, h})
	if !errors.Is(bad.err, w.ErrInvalid) {
		t.Fatal(bad.err)
	}
	_, bad = concurrent(t, s, u, ids(), [2]w.Operation{folder("Work"), folder("Work")})
	if !errors.Is(bad.err, w.ErrConflict) {
		t.Fatal(bad.err)
	}
	id := app.NewID()
	op := task("retry")
	r1, r2 := concurrent(t, s, u, [2]string{id, id}, [2]w.Operation{op, op})
	if r2.err != nil || r1.b.Seq != r2.b.Seq {
		t.Fatal(r1, r2)
	}
	snap, err := s.Snapshot(ctx, u)
	if err != nil || len(snap.Board.Tasks) != 3 || len(snap.Board.Edges) != 1 || len(snap.Board.Folders) != 3 {
		t.Fatal(snap, err)
	}
	_, page, more, err := s.Changes(ctx, u, first.Seq, 2)
	if err != nil || len(page) != 2 || !more {
		t.Fatal(page, more, err)
	}
	_, page, more, err = s.Changes(ctx, u, page[1].Seq, 2)
	if err != nil || len(page) != 2 || more || page[1].Seq != r1.b.Seq {
		t.Fatal(page, more, err)
	}
	if _, _, _, err = s.Changes(ctx, u, snap.Seq+1, 2); !errors.Is(err, w.ErrResyncRequired) {
		t.Fatal(err)
	}
	_, err = p.Exec(ctx, "UPDATE mutations SET created_at=0 WHERE owner_id=$1 AND id=$2", u, id)
	if err != nil {
		t.Fatal(err)
	}
	replay, err := s.Mutate(ctx, u, id, []w.Operation{op})
	if err != nil || replay.Seq != r1.b.Seq || replay.Effects.After.Tasks != nil {
		t.Fatal(replay, err)
	}
	if _, _, _, err = s.Changes(ctx, u, first.Seq, 10); !errors.Is(err, w.ErrResyncRequired) {
		t.Fatal(err)
	}
}

func TestUndo(t *testing.T) {
	p, s := database(t)
	u := user(t, p)
	ctx := t.Context()
	plan, err := s.ExamplePlan(ctx, u, app.NewID())
	if err != nil {
		t.Fatal(err)
	}
	undone, err := s.Undo(ctx, u, app.NewID(), plan.Seq)
	if err != nil || undone.UndoOfSeq != plan.Seq {
		t.Fatal(err)
	}
	snap, err := s.Snapshot(ctx, u)
	if err != nil || len(snap.Board.Tasks) != 0 || len(snap.Board.Folders) != 0 {
		t.Fatal(snap, err)
	}
	if _, err = s.Undo(ctx, u, app.NewID(), undone.Seq); err != nil {
		t.Fatal(err)
	}
	snap, err = s.Snapshot(ctx, u)
	if err != nil || len(snap.View.NextTasks) != 1 {
		t.Fatal(snap, err)
	}
	id := snap.View.NextTasks[0]
	change := mustApply(t, s, u, w.Operation{Type: "set_timezone", Timezone: "Europe/Amsterdam"}, w.Operation{Type: "set_next_order", Task: g.Task{ID: id}, SortKey: "a1"})
	if _, err = s.Undo(ctx, u, app.NewID(), change.Seq); err != nil {
		t.Fatal(err)
	}
	snap, err = s.Snapshot(ctx, u)
	if err != nil || snap.Board.Timezone != "UTC" || len(snap.Board.NextOrder) > 0 {
		t.Fatal(snap, err)
	}
}

func TestCommitOrder(t *testing.T) {
	p, s := database(t)
	ctx := t.Context()
	a, b := user(t, p), user(t, p)
	// Stall A on number allocation after its transaction has already begun.
	tx, err := p.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	if _, err = tx.Exec(ctx, "SELECT id FROM users WHERE id=$1 FOR UPDATE", a); err != nil {
		t.Fatal(err)
	}
	done := make(chan result, 1)
	go func() {
		batch, err := s.Mutate(ctx, a, app.NewID(), []w.Operation{task("late")})
		done <- result{batch, err}
	}()
	deadline := time.Now().Add(5 * time.Second)
	for {
		var blocked bool
		err = tx.QueryRow(ctx, "SELECT EXISTS(SELECT FROM pg_locks WHERE NOT granted AND pg_backend_pid()=ANY(pg_blocking_pids(pid)))").Scan(&blocked)
		if err != nil || time.Now().After(deadline) {
			t.Fatal("writer never blocked", err)
		}
		if blocked {
			break
		}
		time.Sleep(time.Millisecond)
	}
	early := mustApply(t, s, b, task("early"))
	snap, err := s.Snapshot(ctx, a)
	if err != nil || snap.Seq < early.Seq || len(snap.Board.Tasks) != 0 {
		t.Fatal(snap, err)
	}
	if err = tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	late := <-done
	if late.err != nil || late.b.Seq <= snap.Seq {
		t.Fatal(late)
	}
	_, page, _, err := s.Changes(ctx, a, snap.Seq, 10)
	if err != nil || len(page) != 1 || page[0].Seq != late.b.Seq {
		t.Fatal(page, err)
	}
}

func TestConcurrentSnapshots(t *testing.T) {
	p, s := database(t)
	u := user(t, p)
	ctx := t.Context()
	done := make(chan error, 1)
	go func() {
		for i := range 25 {
			if _, err := s.Mutate(ctx, u, app.NewID(), []w.Operation{task(fmt.Sprint(i))}); err != nil {
				done <- err
				return
			}
		}
		done <- nil
	}()
	for {
		snap, err := s.Snapshot(ctx, u)
		if err != nil {
			t.Fatal(err)
		}
		var count int
		err = p.QueryRow(ctx, "SELECT count(*) FROM mutations WHERE owner_id=$1 AND seq<=$2", u, snap.Seq).Scan(&count)
		if err != nil || count != len(snap.Board.Tasks) {
			t.Fatal(count, len(snap.Board.Tasks), err)
		}
		select {
		case err := <-done:
			if err != nil {
				t.Fatal(err)
			}
			return
		default:
		}
	}
}

func TestCascadeAndOwnerIsolation(t *testing.T) {
	p, s := database(t)
	ctx := t.Context()
	u, other := user(t, p), user(t, p)
	root, child := folder("root"), folder("child")
	child.Folder.ParentID = root.Folder.ID
	a, b := task("inside"), task("outside")
	a.Task.FolderID = child.Folder.ID
	link := edge(a.Task.ID, b.Task.ID)
	created := mustApply(t, s, u, root, child, a, b, link, link)
	if len(created.Effects.After.Edges) != 1 {
		t.Fatal("duplicate edge")
	}
	if _, err := s.Mutate(ctx, other, app.NewID(), []w.Operation{root}); !errors.Is(err, w.ErrConflict) {
		t.Fatal("foreign ID collision", err)
	}
	if _, err := s.Mutate(ctx, other, app.NewID(), []w.Operation{link}); !errors.Is(err, w.ErrInvalid) {
		t.Fatal("foreign dependency", err)
	}
	otherSnap, err := s.Snapshot(ctx, other)
	if err != nil || len(otherSnap.Board.Folders)+len(otherSnap.Board.Tasks) != 0 {
		t.Fatal(otherSnap, err)
	}
	removed := mustApply(t, s, u, w.Operation{Type: "delete_folder", Folder: root.Folder})
	snap, err := s.Snapshot(ctx, u)
	if err != nil || len(snap.Board.Folders) != 0 || len(snap.Board.Tasks) != 1 || len(snap.Board.Edges) != 0 {
		t.Fatal(snap, err)
	}
	if _, err = s.Undo(ctx, u, app.NewID(), removed.Seq); err != nil {
		t.Fatal(err)
	}
	snap, err = s.Snapshot(ctx, u)
	if err != nil || len(snap.Board.Folders) != 2 || len(snap.Board.Tasks) != 2 || len(snap.Board.Edges) != 1 || snap.Board.Tasks[a.Task.ID].Number != 1 {
		t.Fatal(snap, err)
	}
}

func TestBatchRollback(t *testing.T) {
	p, s := database(t)
	u := user(t, p)
	a, b := task("A"), task("B")
	_, err := s.Mutate(t.Context(), u, app.NewID(), []w.Operation{a, b, edge(a.Task.ID, b.Task.ID), edge(b.Task.ID, a.Task.ID)})
	var cycle *w.CycleError
	if !errors.As(err, &cycle) {
		t.Fatal(err)
	}
	if got := mustApply(t, s, u, a).Effects.After.Tasks[a.Task.ID].Number; got != 1 {
		t.Fatal("number escaped aborted transaction", got)
	}
}

func TestMutationAttribution(t *testing.T) {
	p, s := database(t)
	ctx := t.Context()
	u, id := user(t, p), app.NewID()
	ops := []w.Operation{task("A")}
	b, err := s.MutateAs(ctx, u, "writer", id, ops)
	if err != nil || b.Actor != "writer" {
		t.Fatal(b, err)
	}
	var actor string
	if err := p.QueryRow(ctx, "SELECT actor FROM mutations WHERE seq=$1", b.Seq).Scan(&actor); err != nil || actor != b.Actor {
		t.Fatal(actor, err)
	}
	replay, err := s.MutateAs(ctx, u, "renamed", id, ops)
	if err != nil || replay.Seq != b.Seq || replay.Actor != b.Actor {
		t.Fatal(replay, err)
	}
	ops[0].Type = "update_task"
	ops[0].ExpectedVersion = 2
	if _, err := s.Mutate(ctx, u, app.NewID(), ops); !errors.Is(err, w.ErrConflict) {
		t.Fatal(err)
	}
	_, changes, _, err := s.Changes(ctx, u, 0, 10)
	if err != nil || len(changes) != 1 || changes[0].Actor != b.Actor {
		t.Fatal(changes, err)
	}
	history, err := s.History(ctx, u, 10)
	if err != nil || len(history) != 1 || history[0].Actor != b.Actor {
		t.Fatal(history, err)
	}
}

func TestInboxAndPinPersistence(t *testing.T) {
	p, s := database(t)
	u, ctx := user(t, p), t.Context()
	a, f := task("A"), folder("F")
	created := mustApply(t, s, u, a, f)
	check := func(folderID string, pinned bool, version int64) {
		t.Helper()
		snap, err := s.Snapshot(ctx, u)
		if err != nil {
			t.Fatal(err)
		}
		got, project := snap.Board.Tasks[a.Task.ID], snap.Board.Folders[f.Folder.ID]
		if got.FolderID != folderID || project.Pinned != pinned || got.Version != version || project.Version != version {
			t.Fatal(got, project)
		}
	}
	check("", false, 1)
	a.Type, a.Task.FolderID = "update_task", f.Folder.ID
	f.Type, f.Folder.Pinned = "update_folder", true
	moved := mustApply(t, s, u, a, f)
	check(f.Folder.ID, true, 2)
	_, changes, _, err := s.Changes(ctx, u, created.Seq, 10)
	if err != nil || len(changes) != 1 || !changes[0].Effects.After.Folders[f.Folder.ID].Pinned || changes[0].Effects.After.Tasks[a.Task.ID].FolderID != f.Folder.ID {
		t.Fatal(changes, err)
	}
	if _, err = s.Undo(ctx, u, app.NewID(), moved.Seq); err != nil {
		t.Fatal(err)
	}
	check("", false, 3)
	var inbox bool
	if err = p.QueryRow(ctx, "SELECT folder_id IS NULL FROM workspace_tasks WHERE id=$1", a.Task.ID).Scan(&inbox); err != nil || !inbox {
		t.Fatal(inbox, err)
	}
}

func TestTaskPrioritySyncAndUndo(t *testing.T) {
	p, s := database(t)
	u := user(t, p)
	op := task("Review")
	op.Task.Priority = "medium"
	id := op.Task.ID
	created := mustApply(t, s, u, op)
	op.Type, op.ExpectedVersion, op.Task.Priority = "update_task", 1, "high"
	updated := mustApply(t, s, u, op)
	_, changes, _, err := s.Changes(t.Context(), u, created.Seq, 10)
	if err != nil || len(changes) != 1 || changes[0].Effects.Before.Tasks[id].Priority != "medium" || changes[0].Effects.After.Tasks[id].Priority != "high" {
		t.Fatal(changes, err)
	}
	if _, err := s.Undo(t.Context(), u, app.NewID(), updated.Seq); err != nil {
		t.Fatal(err)
	}
	snap, err := s.Snapshot(t.Context(), u)
	if got := snap.Board.Tasks[id]; err != nil || got.Priority != "medium" || got.Version != 3 {
		t.Fatal(got, err)
	}
	if _, err := p.Exec(t.Context(), "UPDATE workspace_tasks SET priority='urgent' WHERE id=$1", id); err == nil {
		t.Fatal("database accepted invalid priority")
	}
}

func TestTimeboxingConstraints(t *testing.T) {
	p, s := database(t)
	u := user(t, p)
	op := task("Plan")
	mustApply(t, s, u, op)
	for _, assignment := range []string{
		"estimate_min=0", "estimate_min=1441",
		"scheduled_start_min=-1", "scheduled_start_min=1440",
		"scheduled_duration_min=0", "scheduled_duration_min=1441",
		"scheduled_date=NULL",
	} {
		if _, err := p.Exec(t.Context(), "UPDATE workspace_tasks SET "+assignment+" WHERE id=$1", op.Task.ID); err == nil {
			t.Errorf("database accepted %s", assignment)
		}
	}
}

func TestPreferencesVersionedUndo(t *testing.T) {
	p, s := database(t)
	u := user(t, p)
	ctx := t.Context()
	mustApply(t, s, u, w.Operation{Type: "set_timezone", Timezone: "Europe/Amsterdam"})
	defaults := g.DefaultWorkspacePrefs()
	custom := defaults
	custom.SnapMinutes, custom.DefaultDurationMin = 30, 90
	op := w.Operation{Type: "set_prefs", Prefs: &custom}
	first := mustApply(t, s, u, op)
	if *first.Effects.Before.Prefs != defaults || *first.Effects.After.Prefs != custom {
		t.Fatal(first)
	}
	op.ExpectedVersion = 1
	op.Prefs = &defaults
	mustApply(t, s, u, op)
	if _, err := s.Mutate(ctx, u, app.NewID(), []w.Operation{op}); !errors.Is(err, w.ErrConflict) {
		t.Fatal(err)
	}
	last := mustApply(t, s, u, w.Operation{Type: "set_prefs", Prefs: &custom})
	if _, err := s.Undo(ctx, u, app.NewID(), first.Seq); !errors.Is(err, w.ErrUndoConflict) {
		t.Fatal(err)
	}
	if _, err := s.Undo(ctx, u, app.NewID(), last.Seq); err != nil {
		t.Fatal(err)
	}
	snap, err := s.Snapshot(ctx, u)
	if err != nil || snap.Board.Timezone != "Europe/Amsterdam" || *snap.Board.Prefs != defaults || snap.Board.PrefsVersion != 4 {
		t.Fatal(snap, err)
	}
}
