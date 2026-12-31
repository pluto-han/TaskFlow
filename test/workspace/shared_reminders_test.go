package workspace_test

import (
	g "github.com/pluto-han/taskflow/internal/domain/graph"
	w "github.com/pluto-han/taskflow/internal/domain/workspace"
	"testing"
)

func TestSharedReminders(t *testing.T) {
	p, s := database(t)
	ctx := t.Context()
	o, m := user(t, p), user(t, p)
	for _, id := range []string{o, m} {
		if _, err := p.Exec(ctx, "insert into telegram_bindings(owner_id,chat_id,bound_at) values($1,'123',now())", id); err != nil {
			t.Fatal(err)
		}
	}
	f, x := folder("Ship"), task("remind")
	x.Task.FolderID = f.Folder.ID
	x.Task.Due = "2099-01-01T10:00"
	x.Task.Reminder = &g.Reminder{}
	mustApply(t, s, o, f, x)
	check := func(want string) {
		t.Helper()
		var got string
		var n int
		if err := p.QueryRow(ctx, "select count(*),coalesce(min(owner_id::text),'') from workspace_notification_outbox where task_id=$1 and status='pending'", x.Task.ID).Scan(&n, &got); err != nil || got != want || n != 1 {
			t.Fatal(got, n, err)
		}
	}
	check(o)
	join(t, s, o, f.Folder.ID, m, w.Editor)
	mustApply(t, s, o, w.Operation{Type: "set_task_assignees", Task: x.Task, AssigneeIDs: []string{m}})
	check(m)
	if err := s.ChangeMember(ctx, o, f.Folder.ID, m, ""); err != nil {
		t.Fatal(err)
	}
	check(o)
}
