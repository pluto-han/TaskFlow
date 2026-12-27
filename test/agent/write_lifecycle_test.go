package agent_test

import (
	"strings"
	"testing"
)

func chain(t *testing.T) *store {
	s := newStore()
	s.write(t, "add", `{"title":"A","folder":"/A/B"}`)
	s.write(t, "add", `{"title":"B","after":1}`)
	s.write(t, "add", `{"title":"C","after":2}`)
	return s
}

func TestLifecycleUnlock(t *testing.T) {
	for _, name := range []string{"done", "drop"} {
		s := chain(t)
		r := s.write(t, name, `{"tasks":[1,"#1"]}`)
		items := r.Data.(object)["unlocked"].([]object)
		if len(items) != 1 || items[0]["ref"] != "#2" || !strings.Contains(r.Text, "#2") {
			t.Fatal(r)
		}
		s.write(t, "reopen", `{"task":1}`)
		for _, task := range s.board.Tasks {
			if task.Status != "open" {
				t.Fatal(task)
			}
		}
	}
}
func TestCascade(t *testing.T) {
	s := chain(t)
	r := s.write(t, "drop", `{"task":1,"with_after":true}`)
	if len(r.Data.(object)["unlocked"].([]object)) != 0 || *r.Seq != 4 {
		t.Fatal(r)
	}
	for _, task := range s.board.Tasks {
		if task.Status != "dropped" {
			t.Fatal(task)
		}
	}
}
func TestPauseResumeDelete(t *testing.T) {
	s := chain(t)
	for _, name := range []string{"pause", "resume"} {
		s.write(t, name, `{"tasks":[2,3],"folder":"/A"}`)
		paused := name == "pause"
		for _, task := range s.board.Tasks {
			if task.Paused != (task.Number != 1 && paused) {
				t.Fatal(task)
			}
		}
		for _, f := range s.board.Folders {
			if f.Archived != (f.Name == "A" && paused) {
				t.Fatal(f)
			}
		}
	}
	s.reject(t, "delete", `{"task":2,"folder":"/missing"}`, "NOT_FOUND")
	r := s.write(t, "delete", `{"task":2,"folders":["/A","/A/B"]}`)
	if *r.Seq != 6 || len(s.board.Tasks) != 1 || len(s.board.Folders) != 0 || len(s.board.Edges) != 0 {
		t.Fatal(s.board)
	}
}
