package workspace_test

import (
	app "github.com/pluto-han/taskflow/internal/application/workspace"
	w "github.com/pluto-han/taskflow/internal/domain/workspace"
	"testing"
)

func join(t *testing.T, s *app.Service, owner, folder, member string, role w.Role) {
	t.Helper()
	_, token, err := s.Invite(t.Context(), owner, folder, role, 3, nil)
	if err != nil {
		t.Fatal(err)
	}
	if id, err := s.AcceptInvitation(t.Context(), member, token); err != nil || id != folder {
		t.Fatal(id, err)
	}
}
func TestFolderInvitation(t *testing.T) {
	p, s := database(t)
	ctx := t.Context()
	o, m := user(t, p), user(t, p)
	f := folder("Ship")
	mustApply(t, s, o, f)
	id := f.Folder.ID
	check := func(token, status string) {
		t.Helper()
		v, err := s.PreviewInvitation(ctx, token)
		if err != nil || v.Status != status {
			t.Fatal(v, err)
		}
	}
	_, old, err := s.Invite(ctx, o, id, w.Viewer, 1, nil)
	if err != nil {
		t.Fatal(err)
	}
	check(old, "valid")
	n := 1
	_, token, err := s.Invite(ctx, o, id, w.Editor, 1, &n)
	if err != nil {
		t.Fatal(err)
	}
	check(old, "revoked")
	if _, err = s.AcceptInvitation(ctx, m, old); err != w.ErrInvitation {
		t.Fatal(err)
	}
	if _, err = s.AcceptInvitation(ctx, m, token); err != nil {
		t.Fatal(err)
	}
	check(token, "exhausted")
	if err = s.RevokeInvitation(ctx, o, id); err != nil {
		t.Fatal(err)
	}
	check(token, "revoked")
	_, token, err = s.Invite(ctx, o, id, w.Editor, 1, nil)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = p.Exec(ctx, "update folder_invitations set expires_at=0 where folder_id=$1", id); err != nil {
		t.Fatal(err)
	}
	check(token, "expired")
}
