package agent_test

import (
	"strings"
	"testing"
)

func TestDependencies(t *testing.T) {
	s := newStore()
	for range 3 {
		s.write(t, "add", `{"title":"task"}`)
	}
	s.write(t, "dep_add", `{"before":"#1","after":2}`)
	if len(s.board.Edges) != 1 {
		t.Fatal(s.board.Edges)
	}
	s.write(t, "dep_remove", `{"before":1,"after":"#2"}`)
	if len(s.board.Edges) != 0 {
		t.Fatal(s.board.Edges)
	}
	s.write(t, "dep_add", `{"tasks":[1,"#2","3"]}`)
	if len(s.board.Edges) != 2 {
		t.Fatal(s.board.Edges)
	}
	for _, args := range []string{`{"before":3,"after":1}`, `{"tasks":[1,1]}`} {
		te := s.reject(t, "dep_add", args, "CYCLE_DETECTED")
		if te.Status != 400 || len(te.CyclePath) == 0 || !strings.Contains(te.Message, "#1") {
			t.Fatal(te)
		}
	}
	for _, args := range []string{`{"tasks":[1]}`, `{"tasks":[1,2],"before":1}`, `{"after":2}`} {
		s.reject(t, "dep_add", args, "INVALID_ARGUMENT")
	}
	if len(s.batches) != 6 {
		t.Fatal(s.batches)
	}
}

func TestUndo(t *testing.T) {
	s := chain(t)
	if te := s.reject(t, "undo", `{"seq":1}`, "UNDO_CONFLICT"); te.Status != 409 {
		t.Fatal(te)
	}
	s.reject(t, "undo", `{"seq":0}`, "INVALID_ARGUMENT")
	r := s.write(t, "undo", `{"seq":3,"request_id":"`+uuid+`"}`)
	if *r.Seq != 4 || len(s.board.Tasks) != 2 || len(s.board.Edges) != 1 || s.batches[3].Actor != "Agent" || s.batches[3].ID != uuid {
		t.Fatal(s.board)
	}
}
