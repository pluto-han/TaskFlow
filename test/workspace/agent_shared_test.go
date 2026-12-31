package workspace_test

import (
	"errors"
	a "github.com/pluto-han/taskflow/internal/application/agenttools"
	w "github.com/pluto-han/taskflow/internal/domain/workspace"
	"strings"
	"testing"
)

func TestAgentShared(t *testing.T) {
	p, s := database(t)
	ctx := t.Context()
	o, m := user(t, p), user(t, p)
	f, x := folder("Ship"), task("public")
	x.Task.FolderID = f.Folder.ID
	mustApply(t, s, o, f, x)
	join(t, s, o, f.Folder.ID, m, w.Viewer)
	mustApply(t, s, o, w.Operation{Type: "set_task_assignees", Task: x.Task, AssigneeIDs: []string{m}})
	e := a.New(s)
	snap, err := s.Snapshot(ctx, m)
	if err != nil {
		t.Fatal(err)
	}
	sh := snap.Board.Shares[f.Folder.ID]
	prefix := "@" + sh.OwnerHandle
	for tool, args := range map[string]string{"show": `{"task":"@owner#1"}`, "next": "{}", "tree": "{}", "graph": "{}", "list": `{"folder":"@owner/Ship"}`, "search": `{"query":"public"}`} {
		r, err := e.Call(ctx, m, "bot", tool, []byte(strings.ReplaceAll(args, "@owner", prefix)))
		if err != nil || !strings.Contains(r.Text, prefix+"#1") || !strings.Contains(r.Text, "@"+sh.Members[1].Handle) {
			t.Fatal(tool, r.Text, err)
		}
	}
	for tool, args := range map[string]string{"done": `{"task":"@owner#1"}`, "delete": `{"task":"@owner#1"}`, "apply": `{"dry_run":true,"tasks":[{"folder":"@owner/Ship","title":"new"}]}`, "add": `{"folder":"@owner/Ship","title":"new"}`} {
		_, err := e.Call(ctx, m, "bot", tool, []byte(strings.ReplaceAll(args, "@owner", prefix)))
		var te *a.ToolError
		if !errors.As(err, &te) || te.Status != 403 {
			t.Fatal(tool, err)
		}
	}
	current, err := s.Snapshot(ctx, m)
	if err != nil || current.Seq != snap.Seq {
		t.Fatal(current.Seq, err)
	}
	if err = s.ChangeMember(ctx, o, f.Folder.ID, m, w.Editor); err != nil {
		t.Fatal(err)
	}
	r, err := e.Call(ctx, m, "bot", "add", []byte(`{"folder":"`+prefix+`/Ship/sub","title":"new"}`))
	if err != nil || !strings.Contains(r.Text, prefix+"#2") {
		t.Fatal(r.Text, err)
	}
}
