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

func TestFolderMembers(t *testing.T) {
	p, s := database(t)
	ctx := t.Context()
	o, m := user(t, p), user(t, p)
	f, x := folder("Ship"), task("work")
	id := f.Folder.ID
	x.Task.FolderID = id
	mustApply(t, s, o, f, x)
	for _, actor := range []string{o, m} {
		join(t, s, o, id, m, w.Editor)
		if err := s.ChangeMember(ctx, m, id, m, w.Editor); err != w.ErrForbidden {
			t.Fatal(err)
		}
		if err := s.ChangeMember(ctx, o, id, m, w.Viewer); err != nil {
			t.Fatal(err)
		}
		if _, err := p.Exec(ctx, "insert into task_assignees values($1,$2,0)", x.Task.ID, m); err != nil {
			t.Fatal(err)
		}
		if _, err := p.Exec(ctx, "insert into workspace_notification_outbox(owner_id,task_id,fire_at,title,expires_at) values($1,$2,now(),'x',now())", m, x.Task.ID); err != nil {
			t.Fatal(err)
		}
		v, err := s.Sharing(ctx, m, id)
		if err != nil || v.Role != w.Viewer || v.Invitation != nil || len(v.Members) != 2 || v.Members[1].AssignedCount != 1 {
			t.Fatal(v, err)
		}
		if err = s.ChangeMember(ctx, actor, id, m, ""); err != nil {
			t.Fatal(err)
		}
		if _, err = s.Sharing(ctx, m, id); err != w.ErrForbidden {
			t.Fatal(err)
		}
		var n int
		if err = p.QueryRow(ctx, "select (select count(*) from task_assignees where task_id=$1)+(select count(*) from workspace_notification_outbox where task_id=$1)", x.Task.ID).Scan(&n); err != nil || n != 0 {
			t.Fatal(n, err)
		}
	}
}
