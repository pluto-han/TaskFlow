package agent_test

import (
	"strings"
	"testing"

	a "github.com/pluto-han/taskflow/internal/application/agenttools"
	app "github.com/pluto-han/taskflow/internal/application/workspace"
)

func TestApplyPreviewAndCommit(t *testing.T) {
	s := newStore()
	s.write(t, "add", `{"title":"Existing","folder":"/Work"}`)
	const plan = `"folders":[{"path":"/Work/A/B"},{"path":"/Work/A","sort_mode":"due","color":"red"}],
 "tasks":[{"ref":"build","title":"Build","folder":"/Work/A/B","before":["ship"]},
 {"ref":"ship","title":"Ship","folder":"/Work/A/C","due":"2031-02-01 11:00"},
 {"title":"Review","folder":"/Work/A/C","after":["ship"]}],
 "edges":[{"before":"#1","after":"ship"}],"request_id":"` + uuid + `"}`
	preview, err := s.call(t, "apply", `{"dry_run":true,`+plan)
	if err != nil || preview.Seq != nil || s.calls != 1 || len(s.board.Tasks) != 1 || len(s.board.Folders) != 1 || len(s.batches) != 1 {
		t.Fatal(preview, err, s.board)
	}
	data := preview.Data.(object)
	if data["dry_run"] != true || len(data["folders"].([]object)) != 3 || len(data["edges"].([]object)) != 3 || len(data["tasks"].([]object)) != 3 || len(data["ready"].([]object)) != 1 || !strings.Contains(preview.Text, "Build") {
		t.Fatal(data)
	}
	r := s.write(t, "apply", "{"+plan)
	data = r.Data.(object)
	if *r.Seq != 2 || s.calls != 2 || len(s.board.Folders) != 4 || len(s.board.Tasks) != 4 || len(s.board.Edges) != 3 || s.batches[1].Actor != "Agent" {
		t.Fatal(s.board)
	}
	if data["dry_run"] != false || data["refs"].(object)["ship"] != "#3" || data["ready"].([]object)[0]["ref"] != "#2" || data["folders"].([]object)[0]["sort_mode"] != "due" {
		t.Fatal(data)
	}
	if *s.write(t, "apply", "{"+plan).Seq != 2 || len(s.batches) != 2 {
		t.Fatal(s.batches)
	}
}

func TestApplyPreflight(t *testing.T) {
	s := newStore()
	for _, args := range []string{
		`{"tasks":[{"title":"A","ref":"a"},{"title":"B","ref":"a"}]}`,
		`{"tasks":[{"title":"A","after":["unknown"]}]}`,
		`{"tasks":[{"title":" "}]}`,
		`{"tasks":[{"title":"A","due":"2026-02-29"}]}`,
		`{"folders":[{"path":"/A","sort_mode":"bad"}]}`,
		`{"tasks":[{"title":"A","before":"x"}]}`,
	} {
		s.reject(t, "apply", args, "INVALID_ARGUMENT")
	}
	s.reject(t, "apply", `{"folders":[{"path":"/A"},{"path":"/A"}]}`, "CONFLICT")
	for _, dry := range []string{"true", "false"} {
		te := s.reject(t, "apply", `{"dry_run":`+dry+`,"tasks":[{"ref":"a","title":"A","after":["b"]},{"ref":"b","title":"B","after":["a"]}]}`, "CYCLE_DETECTED")
		if len(te.CyclePath) != 2 || !strings.Contains(te.Message, "b -> a") {
			t.Fatal(te)
		}
	}
	if s.calls != 0 || len(s.board.Folders)+len(s.board.Tasks) != 0 {
		t.Fatal(s)
	}
}

func TestAllToolHandlers(t *testing.T) {
	s := newStore()
	tools := a.New(app.New(s)).Tools()
	if len(tools) != 20 {
		t.Fatal(len(tools))
	}
	for _, tool := range tools {
		_, err := s.call(t, tool.Name, "{}")
		if te, ok := err.(*a.ToolError); ok && te.Code == "NOT_IMPLEMENTED" {
			t.Error(tool.Name)
		}
	}
}
