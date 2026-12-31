package workspace_test

import (
	app "github.com/pluto-han/taskflow/internal/application/workspace"
	w "github.com/pluto-han/taskflow/internal/domain/workspace"
	"testing"
)

func TestSharedMutations(t *testing.T) {
	p, s := database(t)
	ctx := t.Context()
	o, m, v := user(t, p), user(t, p), user(t, p)
	f := folder("Ship")
	mustApply(t, s, o, f)
	id := f.Folder.ID
	join(t, s, o, id, m, w.Editor)
	join(t, s, o, id, v, w.Viewer)
	shared := task("shared")
	shared.Task.FolderID = id
	if _, err := s.Mutate(ctx, v, app.NewID(), []w.Operation{shared}); err != w.ErrForbidden {
		t.Fatal(err)
	}
	assign := w.Operation{Type: "set_task_assignees", Task: shared.Task, AssigneeIDs: []string{m, v}}
	mustApply(t, s, m, shared, assign)
	var count int
	if err := p.QueryRow(ctx, "select count(*) from task_assignees a join workspace_tasks t on t.id=a.task_id where t.owner_id=$1 and t.id=$2 and t.number=1", o, shared.Task.ID).Scan(&count); err != nil || count != 2 {
		t.Fatal(count, err)
	}
	private := task("mine")
	mustApply(t, s, m, private)
	assign.AssigneeIDs = []string{app.NewID()}
	move := shared
	move.Type = "update_task"
	move.Task.FolderID = ""
	for _, op := range []w.Operation{assign, move, edge(shared.Task.ID, private.Task.ID), {Type: "delete_folder", Folder: f.Folder}} {
		if _, err := s.Mutate(ctx, m, app.NewID(), []w.Operation{op}); err != w.ErrForbidden && err != w.ErrInvalid {
			t.Fatal(op.Type, err)
		}
	}
	done := make(chan result, 2)
	for _, u := range []string{o, m} {
		go func() {
			x := task("shared")
			x.Task.FolderID = id
			b, err := s.Mutate(ctx, u, app.NewID(), []w.Operation{task("private"), x})
			done <- result{b, err}
		}()
	}
	a, b := <-done, <-done
	if a.err != nil || b.err != nil || a.b.Seq == b.b.Seq {
		t.Fatal(a.err, b.err)
	}
}

func TestSharedRootAndUndo(t *testing.T) {
	p, s := database(t)
	ctx := t.Context()
	o, m := user(t, p), user(t, p)
	parent, f, x := folder("private"), folder("Ship"), task("public")
	f.Folder.ParentID = parent.Folder.ID
	x.Task.FolderID = f.Folder.ID
	mustApply(t, s, o, parent, f, x)
	join(t, s, o, f.Folder.ID, m, w.Editor)
	f.Type = "update_folder"
	f.Folder.Name = "Launch"
	mustApply(t, s, o, f)
	f.Folder.ParentID = ""
	f.Folder.Name = "Shared"
	edit := mustApply(t, s, m, f)
	if edit.Effects.After.Folders[f.Folder.ID].ParentID != "" {
		t.Fatal("private parent exposed")
	}
	if _, err := s.Undo(ctx, m, app.NewID(), edit.Seq); err != nil {
		t.Fatal(err)
	}
	snap, err := s.Snapshot(ctx, o)
	if err != nil || snap.Board.Folders[f.Folder.ID].ParentID != parent.Folder.ID {
		t.Fatal(snap, err)
	}
	mustApply(t, s, o, w.Operation{Type: "set_task_assignees", Task: x.Task, AssigneeIDs: []string{m}})
	deleted := mustApply(t, s, o, w.Operation{Type: "delete_task", Task: x.Task})
	if err = s.ChangeMember(ctx, o, f.Folder.ID, m, ""); err != nil {
		t.Fatal(err)
	}
	if _, err = s.Undo(ctx, o, app.NewID(), deleted.Seq); err != w.ErrUndoConflict {
		t.Fatal(err)
	}
}
