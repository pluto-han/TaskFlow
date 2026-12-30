package graph_test

import (
	"encoding/json"
	"os"
	"slices"
	"testing"
	"time"

	g "github.com/pluto-han/taskflow/internal/domain/graph"
)

func fixture(t *testing.T, name string, dst any) {
	raw, err := os.ReadFile("../../fixtures/" + name + ".json")
	if err != nil {
		t.Fatal(err)
	}
	if err = json.Unmarshal(raw, dst); err != nil {
		t.Fatal(err)
	}
}

func TestFixtures(t *testing.T) {
	var keys [][3]string
	fixture(t, "sort_key", &keys)
	for _, k := range keys {
		if got, err := g.SortKeyBetween(k[0], k[1]); err != nil || got != k[2] {
			t.Fatal(k, got, err)
		}
	}
	var f struct {
		CycleEdge                              g.Edge
		Board                                  g.Board
		Path, Folder, Instants, Statuses, Next []string
		Deadline                               string
		Steps                                  g.Steps
		Unlocks                                int
	}
	fixture(t, "dag_board", &f)
	b := f.Board
	if g.Acyclic(append(b.Edges, f.CycleEdge)) || !slices.Equal(g.FindPath(b.Edges, f.CycleEdge.AfterID, f.CycleEdge.BeforeID), f.Path) {
		t.Fatal("BFS")
	}
	for _, mode := range []string{"manual", "due", "start", "created"} {
		folder := b.Folders["F"]
		folder.SortMode = mode
		b.Folders["F"] = folder
		if !slices.Equal(b.FolderOpenTasks("F"), f.Folder) {
			t.Fatal(mode)
		}
	}
	for i, instant := range f.Instants {
		now, err := time.Parse(time.RFC3339, instant)
		if err != nil {
			t.Fatal(err)
		}
		v, err := b.Now(now)
		s := v.Summary["A"]
		if err != nil || s.Status != f.Statuses[i] || s.Steps != f.Steps || s.Unlocks != f.Unlocks || s.EffectiveDeadline != f.Deadline || v.Summary["B"].EffectiveDeadline != "2026-12-30T24:00" || i == 1 && !slices.Equal(v.NextTasks, f.Next) {
			t.Fatal(v, err)
		}
	}
}

func TestBlocking(t *testing.T) {
	for _, status := range []string{"paused", "archived", "done", "dropped"} {
		b := g.Board{Folders: map[string]g.Folder{"F": {Archived: status != "paused"}}, Tasks: map[string]g.Task{"a": {FolderID: "F", Paused: true, Status: status}, "b": {}}, Edges: []g.Edge{{BeforeID: "a", AfterID: "b"}}}
		v, err := b.Now(time.Now())
		if err != nil || v.Summary["a"].Status != status || (v.Summary["b"].Status == "ready") != b.Tasks["a"].Closed() {
			t.Fatal(v, err)
		}
	}
}

func TestOrdering(t *testing.T) {
	b := g.Board{
		Folders: map[string]g.Folder{"root": {SortKey: "a0"}, "child": {ParentID: "root"}, "hidden": {HiddenFromNext: true}},
		Tasks: map[string]g.Task{
			"a": {FolderID: "root", SortKey: "a1", CreatedAt: 2, StartDate: "2026-03-07"},
			"b": {FolderID: "root", SortKey: "a1", CreatedAt: 1, StartDate: "2026-03-08"},
			"c": {FolderID: "root", SortKey: "a0", CreatedAt: 3, Due: "2026-03-09"},
			"d": {FolderID: "child", SortKey: "a0"},
			"e": {FolderID: "hidden"},
			"f": {FolderID: "child", SortKey: "a1"},
		},
		NextOrder: map[string]string{"f": "a0"},
	}
	v, err := b.Now(time.Date(2026, 3, 9, 0, 0, 0, 0, time.UTC))
	if err != nil || !slices.Equal(v.NextTasks, []string{"c", "f", "a", "b", "d"}) || v.Summary["e"].Status != "ready" {
		t.Fatal(v, err)
	}
	for mode, want := range map[string][]string{
		"manual": {"c", "a", "b"}, "due": {"c", "a", "b"}, "created": {"b", "a", "c"}, "start": {"a", "b", "c"},
	} {
		b.Folders["root"] = g.Folder{SortMode: mode}
		if got := b.FolderOpenTasks("root"); !slices.Equal(got, want) {
			t.Fatal(mode, got)
		}
	}
}

func TestInboxFixture(t *testing.T) {
	var fixtureData struct {
		Inbox struct {
			Board           g.Board
			Next, AfterDone []string
			Deadline        string
		}
	}
	fixture(t, "dag_board", &fixtureData)
	f := fixtureData.Inbox
	b := f.Board
	v, err := b.Now(time.Time{})
	if err != nil || !slices.Equal(v.NextTasks, f.Next) || !slices.Equal(b.FolderOpenTasks(""), []string{"A"}) ||
		v.Summary["A"].Unlocks != 1 || v.Summary["A"].EffectiveDeadline != f.Deadline || v.Summary["B"].Status != "waiting" {
		t.Fatal(v, err)
	}
	a := b.Tasks["A"]
	a.Status = "done"
	b.Tasks["A"] = a
	v, err = b.Now(time.Time{})
	if err != nil || !slices.Equal(v.NextTasks, f.AfterDone) || v.Summary["B"].Status != "ready" {
		t.Fatal(v, err)
	}
}

func TestSkipUnlocksOnlySatisfiedDependencies(t *testing.T) {
	b := g.Board{Tasks: map[string]g.Task{}, Edges: []g.Edge{
		{BeforeID: "skip", AfterID: "single"}, {BeforeID: "skip", AfterID: "both"}, {BeforeID: "other", AfterID: "both"},
	}}
	for _, id := range []string{"skip", "single", "both", "other"} {
		b.Tasks[id] = g.Task{ID: id, Status: "open"}
	}
	for _, status := range []string{"open", "dropped", "open"} {
		b.Tasks["skip"] = g.Task{ID: "skip", Status: status}
		v, err := b.Now(time.Time{})
		if err != nil {
			t.Fatal(err)
		}
		want, waiting := "waiting", 1
		if status == "dropped" {
			want, waiting = "ready", 0
		}
		if s := v.Summary["single"]; s.Status != want || s.WaitingOn != waiting {
			t.Fatal(status, s)
		}
		if s := v.Summary["both"]; s.Status != "waiting" || s.WaitingOn != waiting+1 {
			t.Fatal(status, s)
		}
	}
}
