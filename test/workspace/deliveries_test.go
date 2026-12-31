package workspace_test

import (
	app "github.com/pluto-han/taskflow/internal/application/workspace"
	w "github.com/pluto-han/taskflow/internal/domain/workspace"
	"testing"
)

func TestDeliveriesClipping(t *testing.T) {
	p, s := database(t)
	ctx := t.Context()
	o, m := user(t, p), user(t, p)
	f, x := folder("Ship"), task("public")
	x.Task.FolderID = f.Folder.ID
	initial := mustApply(t, s, o, f, x)
	wakes := map[string]int64{}
	s.SetWake(func(u string, seq int64) { wakes[u] = seq })
	join(t, s, o, f.Folder.ID, m, w.Editor)
	_, bs, _, err := s.Changes(ctx, m, initial.Seq, 10)
	if err != nil || len(bs) != 1 || len(bs[0].Effects.After.Tasks) != 1 {
		t.Fatal(bs, err)
	}
	y := task("more")
	y.Task.FolderID = f.Folder.ID
	b := mustApply(t, s, o, task("secret"), y)
	_, bs, _, err = s.Changes(ctx, m, b.Seq-1, 10)
	if err != nil || len(bs) != 1 || len(bs[0].Effects.After.Tasks) != 1 || bs[0].Effects.After.Tasks[y.Task.ID].Title != "more" || wakes[m] != b.Seq {
		t.Fatal(bs, err, wakes)
	}
	z := task("member")
	z.Task.FolderID = f.Folder.ID
	edit := mustApply(t, s, m, z)
	if wakes[o] != edit.Seq {
		t.Fatal(wakes)
	}
	if err = s.ChangeMember(ctx, o, f.Folder.ID, m, ""); err != nil {
		t.Fatal(err)
	}
	_, bs, _, err = s.Changes(ctx, m, edit.Seq, 10)
	if err != nil || len(bs) != 1 || len(bs[0].Effects.Events) != 1 || bs[0].Effects.Events[0].Type != "access_revoked" || len(bs[0].Effects.Events[0].TaskIDs) != 3 || wakes[m] != bs[0].Seq {
		t.Fatal(bs, err)
	}
	_, history, _, err := s.Changes(ctx, m, initial.Seq, 10)
	if err != nil {
		t.Fatal(err)
	}
	for _, prior := range history {
		if len(prior.Effects.After.Tasks) > 0 {
			t.Fatal("revoked content replayed")
		}
	}
	if _, err = s.Undo(ctx, m, app.NewID(), edit.Seq); err != w.ErrForbidden {
		t.Fatal(err)
	}
}
