package workspace_test

import (
	w "github.com/pluto-han/taskflow/internal/domain/workspace"
	"testing"
)

func TestSharedSnapshotAndChanges(t *testing.T) {
	p, s := database(t)
	ctx := t.Context()
	o, m := user(t, p), user(t, p)
	parent, f, x, hidden := folder("private"), folder("Ship"), task("public"), task("secret")
	f.Folder.ParentID = parent.Folder.ID
	x.Task.FolderID = f.Folder.ID
	mustApply(t, s, o, parent, f, x, hidden, edge(hidden.Task.ID, x.Task.ID))
	join(t, s, o, f.Folder.ID, m, w.Viewer)
	snap, err := s.Snapshot(ctx, m)
	if err != nil {
		t.Fatal(err)
	}
	b := snap.Board
	sh := b.Shares[f.Folder.ID]
	if len(b.Tasks) != 1 || len(b.Edges) != 0 || len(b.Folders) != 1 || b.Folders[f.Folder.ID].ParentID != "" || sh.OwnerHandle == "" || sh.Role != "viewer" || len(sh.Members) != 2 {
		t.Fatal(b)
	}
	mustApply(t, s, o, w.Operation{Type: "set_task_assignees", Task: x.Task, AssigneeIDs: []string{m}})
	_, bs, _, err := s.Changes(ctx, m, snap.Seq, 10)
	if err != nil || len(bs) != 1 {
		t.Fatal(bs, err)
	}
	after := bs[0].Effects.After
	if len(after.Assignees[x.Task.ID]) != 1 || after.Shares[f.Folder.ID].Role != "viewer" {
		t.Fatal(after)
	}
	order := w.Operation{Type: "set_next_order", Task: x.Task, SortKey: "a1"}
	mustApply(t, s, m, order)
	order.SortKey = "a2"
	mustApply(t, s, o, order)
	for u, key := range map[string]string{m: "a1", o: "a2"} {
		snap, err = s.Snapshot(ctx, u)
		if err != nil || snap.Board.NextOrder[x.Task.ID] != key || len(snap.Board.Assignees[x.Task.ID]) != 1 {
			t.Fatal(snap, err)
		}
	}
	if err = s.ChangeMember(ctx, m, f.Folder.ID, m, ""); err != nil {
		t.Fatal(err)
	}
	snap, err = s.Snapshot(ctx, m)
	if err != nil || len(snap.Board.Tasks)+len(snap.Board.NextOrder) != 0 {
		t.Fatal(snap, err)
	}
}
