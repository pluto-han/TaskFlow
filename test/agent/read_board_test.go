package agent_test

import (
	"context"
	"encoding/json"
	"fmt"
	"testing"

	a "github.com/pluto-han/taskflow/internal/application/agenttools"
	app "github.com/pluto-han/taskflow/internal/application/workspace"
	g "github.com/pluto-han/taskflow/internal/domain/graph"
	w "github.com/pluto-han/taskflow/internal/domain/workspace"
)

type repository struct {
	w.Repository
	board g.Board
}

func (r *repository) LoadSnapshot(context.Context, string) (w.Snapshot, error) {
	return w.Snapshot{Board: r.board, Seq: 42}, nil
}

func board() g.Board {
	return g.Board{Timezone: "Europe/Amsterdam", Folders: map[string]g.Folder{
		"work": {Name: "Work", SortKey: "a0"}, "sub": {ParentID: "work", Name: "Launch"}, "other": {Name: "Other", SortKey: "a1", HiddenFromNext: true},
	}, Tasks: map[string]g.Task{
		"a": {Number: 1, Title: "Plan", FolderID: "sub", SortKey: "z"},
		"b": {Number: 2, Title: "Ship", FolderID: "sub", Due: "2030-01-01"},
		"c": {Number: 3, Title: "Root", Due: "2031-02-01"},
		"d": {Number: 4, Title: "Closed", FolderID: "sub", Status: "done"},
		"e": {Number: 5, Title: "Hidden", FolderID: "other"},
	}, Edges: []g.Edge{{BeforeID: "a", AfterID: "b"}}}
}

type object = map[string]any

func read(t *testing.T, b g.Board, name, args string) object {
	t.Helper()
	e := a.New(app.New(&repository{board: b}))
	reply, err := e.Call(t.Context(), "user", "", name, json.RawMessage(args))
	if err != nil || reply.Seq == nil || *reply.Seq != 42 || reply.Text == "" {
		t.Fatalf("%s: %+v %v", name, reply, err)
	}
	return reply.Data.(object)
}

func TestBoardReads(t *testing.T) {
	b := board()
	tree := read(t, b, "tree", "")
	folders := tree["folders"].([]object)
	work := folders[0]
	if work["open"] != 2 || work["ready"] != 1 || work["children"].([]object)[0]["path"] != "/Work/Launch" || tree["unfiled"].(object)["ready"] != 1 || folders[1]["hidden_from_next"] != true {
		t.Fatal(tree)
	}
	tasks := read(t, b, "next", "null")["tasks"].([]object)
	if len(tasks) != 2 || tasks[0]["ref"] != "#1" || tasks[0]["effective_deadline"] != "2030-01-01T24:00" || tasks[0]["unlocks"] != 1 || tasks[1]["id"] != "c" {
		t.Fatal(tasks)
	}
	tasks = read(t, b, "next", `{"folder":"/Work"}`)["tasks"].([]object)
	if len(tasks) != 1 || tasks[0]["folder_path"] != "/Work/Launch" {
		t.Fatal(tasks)
	}
	tasks = read(t, b, "list", `{"folder":"/Work/Launch"}`)["tasks"].([]object)
	if len(tasks) != 2 || tasks[0]["id"] != "a" || tasks[1]["status"] != "waiting" {
		t.Fatal(tasks)
	}
	tasks = read(t, b, "list", `{"folder":"/Work/Launch","include_closed":true}`)["tasks"].([]object)
	if len(tasks) != 3 || tasks[2]["id"] != "d" {
		t.Fatal(tasks)
	}
}

func TestBoardLimits(t *testing.T) {
	b := g.Board{Tasks: map[string]g.Task{}}
	for i := range 51 {
		b.Tasks[fmt.Sprint(i)] = g.Task{Number: int64(i + 1)}
	}
	e := a.New(app.New(&repository{board: b}))
	for _, name := range []string{"list", "next"} {
		for args, want := range map[string]int{"{}": 50, `{"limit":1}`: 1, `{"limit":500}`: 51} {
			if n := len(read(t, b, name, args)["tasks"].([]object)); n != want {
				t.Error(name, args, n)
			}
		}
		for _, args := range []string{`{"limit":0}`, `{"limit":501}`, `{"limit":1.5}`, `{"folder":123}`} {
			if _, err := e.Call(t.Context(), "user", "", name, json.RawMessage(args)); err == nil {
				t.Error(name, args)
			}
		}
	}
}
