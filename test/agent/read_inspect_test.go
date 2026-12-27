package agent_test

import (
	"context"
	"encoding/json"
	"strings"
	"testing"

	a "github.com/pluto-han/taskflow/internal/application/agenttools"
	app "github.com/pluto-han/taskflow/internal/application/workspace"
	g "github.com/pluto-han/taskflow/internal/domain/graph"
	w "github.com/pluto-han/taskflow/internal/domain/workspace"
)

func TestShow(t *testing.T) {
	b := board()
	b.Edges = append(b.Edges, g.Edge{BeforeID: "b", AfterID: "c"})
	detail := read(t, b, "show", `{"task":"#2"}`)
	if detail["before"].([]object)[0]["ref"] != "#1" || detail["after"].([]object)[0]["ref"] != "#3" || detail["folder_path"] != "/Work/Launch" {
		t.Fatal(detail)
	}
	summary := detail["summary"].(object)
	if summary["status"] != "waiting" || summary["waiting_on"] != 1 || summary["steps"].(object)["total"] != 3 {
		t.Fatal(summary)
	}
}

func TestSearch(t *testing.T) {
	b := board()
	b.Tasks["a"] = g.Task{Title: "Launch", Description: "draft notes", Number: 1}
	b.Tasks["d"] = g.Task{Title: "Launch draft", Number: 4, Status: "done"}
	b.Folders["work"] = g.Folder{Name: "Draft", Description: "Launch"}
	data := read(t, b, "search", `{"query":"  DRAFT launch  "}`)
	if len(data["tasks"].([]object)) != 1 || len(data["folders"].([]object)) != 1 {
		t.Fatal(data)
	}
	data = read(t, b, "search", `{"query":"draft launch","include_closed":true}`)
	if len(data["tasks"].([]object)) != 2 {
		t.Fatal(data)
	}
	data = read(t, b, "search", `{"query":"launch","limit":1}`)
	if len(data["tasks"].([]object))+len(data["folders"].([]object)) != 1 {
		t.Fatal(data)
	}
}

func TestGraph(t *testing.T) {
	b := board()
	b.Tasks["c"] = g.Task{Number: 3, Title: "Root\"]\nclick t1 [<tag>"}
	b.Edges = append(b.Edges, g.Edge{BeforeID: "b", AfterID: "c"}, g.Edge{BeforeID: "c", AfterID: "e"}, g.Edge{BeforeID: "d", AfterID: "a"})
	data := read(t, b, "graph", `{"folder":"/Work"}`)
	if len(data["tasks"].([]object)) != 3 || len(data["edges"].([]object)) != 2 {
		t.Fatal(data)
	}
	data = read(t, b, "graph", `{"folder":"/Work","include_closed":true}`)
	if len(data["tasks"].([]object)) != 4 || len(data["edges"].([]object)) != 3 {
		t.Fatal(data)
	}
	e := a.New(app.New(&repository{board: b}))
	r, err := e.Call(t.Context(), "user", "", "graph", json.RawMessage(`{"folder":"/Work","format":"mermaid"}`))
	if err != nil || r.Data.(object)["mermaid"] != r.Text {
		t.Fatal(r, err)
	}
	if !strings.HasPrefix(r.Text, "flowchart LR\n") || !strings.Contains(r.Text, "t2 --> t3") || strings.Contains(r.Text, "\nclick") || !strings.Contains(r.Text, "#34;#93;") || strings.Contains(r.Text, "<tag>") {
		t.Fatal(r.Text, err)
	}
}

type historyRepo struct {
	w.Repository
	limit int
}

func (r *historyRepo) History(_ context.Context, _ string, limit int) ([]w.Batch, error) {
	r.limit = limit
	return []w.Batch{{Seq: 9, Actor: "Claude Code", UndoOfSeq: 3, Effects: w.Effects{
		Before: g.Board{Tasks: map[string]g.Task{"a": {}, "b": {}}},
		After:  g.Board{Tasks: map[string]g.Task{"a": {}, "c": {}}},
	}}}, nil
}

func TestLog(t *testing.T) {
	repo := &historyRepo{}
	e := a.New(app.New(repo))
	reply, err := e.Call(t.Context(), "user", "", "log", nil)
	if err != nil || repo.limit != 20 || !strings.Contains(reply.Text, `"seq":9`) || !strings.Contains(reply.Text, "Claude Code") {
		t.Fatal(reply, err)
	}
	entry := reply.Data.(object)["entries"].([]object)[0]
	if entry["undo_of_seq"] != int64(3) || entry["changes"].(object)["tasks"] != 3 {
		t.Fatal(entry)
	}
}

func TestInvalidInspectArgs(t *testing.T) {
	e := a.New(app.New(&repository{board: board()}))
	for name, args := range map[string]string{"show": "{}", "search": `{"query":" "}`, "graph": `{"format":"html"}`, "log": `{"limit":101}`} {
		if _, err := e.Call(t.Context(), "user", "", name, json.RawMessage(args)); err == nil {
			t.Error(name)
		}
	}
}
