package workspace_test

import (
	w "github.com/pluto-han/taskflow/internal/domain/workspace"
	pg "github.com/pluto-han/taskflow/internal/infra/persistence/workspace"
	"testing"
)

func TestFolderAccess(t *testing.T) {
	p, s := database(t)
	ctx := t.Context()
	owner, editor, other := user(t, p), user(t, p), user(t, p)
	a, b, c := folder("a"), folder("b"), folder("c")
	b.Folder.ParentID = a.Folder.ID
	c.Folder.ParentID = b.Folder.ID
	mustApply(t, s, owner, a, b, c)
	tx, err := p.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	if _, err = tx.Exec(ctx, "insert into folder_members values($1,$2,'editor',$3,0)", b.Folder.ID, editor, owner); err != nil {
		t.Fatal(err)
	}
	access, err := pg.ResolveFolderAccess(ctx, tx, editor, c.Folder.ID)
	if err != nil || access.Role != w.Editor || access.ShareRootID != b.Folder.ID || access.OwnerID != owner {
		t.Fatal(access, err)
	}
	if _, err = pg.ResolveFolderAccess(ctx, tx, other, c.Folder.ID); err != w.ErrForbidden {
		t.Fatal(err)
	}
	for _, id := range []string{a.Folder.ID, c.Folder.ID} {
		if err = pg.CheckShareRoot(ctx, tx, owner, id); err != w.ErrInvalid {
			t.Fatal(err)
		}
	}
	if err = pg.CheckShareRoot(ctx, tx, editor, b.Folder.ID); err != w.ErrForbidden {
		t.Fatal(err)
	}
}
