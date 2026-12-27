package agent_test

import (
	"encoding/json"
	"strings"
	"testing"

	a "github.com/pluto-han/taskflow/internal/application/agenttools"
	g "github.com/pluto-han/taskflow/internal/domain/graph"
	w "github.com/pluto-han/taskflow/internal/domain/workspace"
)

const uuid = "aaaaaaaa-1111-2222-3333-444444444444"

func TestRegistry(t *testing.T) {
	e := a.New(nil)
	names := strings.Fields("tree next list show search graph log mkdir add edit done drop reopen pause resume dep_add dep_remove apply undo delete")
	tools := e.Tools()
	if len(tools) != 20 {
		t.Fatal(len(tools))
	}
	for i, m := range tools {
		kind := a.KindRead
		if i >= 7 {
			kind = a.KindWrite
		}
		if i == 19 {
			kind = a.KindDestructive
		}
		if m.Name != names[i] || m.Kind != kind || m.Description == "" || m.InputSchema["type"] != "object" {
			t.Fatal(m)
		}
		delete(m.InputSchema["properties"].(map[string]any), "task")
	}
	show, ok := e.Lookup("show")
	if !ok || show.InputSchema["properties"].(map[string]any)["task"] == nil {
		t.Fatal(show)
	}
	for _, tc := range []struct {
		name, args, code string
		status           int
	}{
		{"unknown", "{}", "NOT_FOUND", 404}, {"add", "[]", "INVALID_ARGUMENT", 400}, {"add", "{}{}", "INVALID_ARGUMENT", 400},
		{"add", "", "NOT_IMPLEMENTED", 501}, {"add", "null", "NOT_IMPLEMENTED", 501}, {"add", "{}", "NOT_IMPLEMENTED", 501},
	} {
		_, err := e.Call(t.Context(), "", "", tc.name, json.RawMessage(tc.args))
		if te, ok := err.(*a.ToolError); !ok || te.Code != tc.code || te.Status != tc.status {
			t.Errorf("%v: %v", tc, err)
		}
	}
}

func TestRefs(t *testing.T) {
	b := g.Board{Tasks: map[string]g.Task{uuid: {Number: 12}}, Folders: map[string]g.Folder{"work": {Name: "Work"}, uuid: {Name: "Launch", ParentID: "work"}}}
	for _, v := range []any{"#12", "12", json.Number("12"), 12.0, uuid} {
		if id, err := a.ResolveTaskRef(b, v); err != nil || id != uuid {
			t.Error(v, id, err)
		}
	}
	for _, v := range []any{nil, "", "#0", "#+12", "-1", 12.5, "13", strings.ToUpper(uuid), strings.ReplaceAll(uuid, "a", "b")} {
		if _, err := a.ResolveTaskRef(b, v); err == nil {
			t.Error(v)
		}
	}
	b.Tasks["duplicate"] = g.Task{Number: 12}
	if _, err := a.ResolveTaskRef(b, 12); err == nil {
		t.Error("ambiguous number")
	}
	for v, want := range map[string]string{"": "", "/": "", "/Work/Launch": uuid, uuid: uuid} {
		if id, err := a.ResolveFolderRef(b, v); err != nil || id != want {
			t.Error(v, id, err)
		}
	}
	for _, v := range []string{"Work", "//", "/Work/..", "/Work/.", "/Work/", "/Missing", "/Work//Launch"} {
		if _, err := a.ResolveFolderRef(b, v); err == nil {
			t.Error(v)
		}
	}
	if a.FolderPath(b, uuid) != "/Work/Launch" || len(a.SubtreeFolderIDs(b, "")) != 3 || !a.SubtreeFolderIDs(b, "work")[uuid] {
		t.Fatal("folder hierarchy")
	}
}

func TestArguments(t *testing.T) {
	if d, err := a.NormalizeDate("2024-02-29 12:45", true); err != nil || d != "2024-02-29T12:45" {
		t.Fatal(d, err)
	}
	for _, v := range []string{"2023-02-29", "2024-01-01T24:00", "2024-01-01T1:00"} {
		if _, err := a.NormalizeDate(v, true); err == nil {
			t.Error(v)
		}
	}
	if _, err := a.NormalizeDate("2024-01-01T12:00", false); err == nil {
		t.Error("time accepted")
	}
	if n, err := a.ParseLimit(nil, 50, 500); n != 50 || err != nil {
		t.Fatal(n, err)
	}
	for _, n := range []int{0, 1, 500, 501} {
		if _, err := a.ParseLimit(&n, 50, 500); (err == nil) != (n == 1 || n == 500) {
			t.Error(n, err)
		}
	}
	for _, v := range []string{"", uuid} {
		if id, err := a.NormalizeRequestID(v); err != nil || !w.ValidID(id) || v != "" && id != v {
			t.Error(id, err)
		}
	}
	if _, err := a.NormalizeRequestID("bad"); err == nil {
		t.Error("invalid ID accepted")
	}
}
