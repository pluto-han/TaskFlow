package agent_test

import (
	"bytes"
	"context"
	"encoding/json"
	"maps"
	"slices"
	"testing"

	a "github.com/pluto-han/taskflow/internal/application/agenttools"
	app "github.com/pluto-han/taskflow/internal/application/workspace"
	g "github.com/pluto-han/taskflow/internal/domain/graph"
	w "github.com/pluto-han/taskflow/internal/domain/workspace"
)

type store struct {
	w.Repository
	board   g.Board
	batches []w.Batch
	hashes  map[string][]byte
	calls   int
	stale   bool
}

func newStore() *store {
	return &store{board: g.Board{Tasks: map[string]g.Task{}, Folders: map[string]g.Folder{}, NextOrder: map[string]string{}, Timezone: "UTC"}, hashes: map[string][]byte{}}
}
func (s *store) LoadSnapshot(context.Context, string) (w.Snapshot, error) {
	b := s.board
	b.Tasks = maps.Clone(b.Tasks)
	b.Folders = maps.Clone(b.Folders)
	b.Edges = slices.Clone(b.Edges)
	return w.Snapshot{Board: b, Seq: int64(len(s.batches))}, nil
}
func (s *store) History(_ context.Context, _ string, limit int) ([]w.Batch, error) {
	var out []w.Batch
	for i := len(s.batches) - 1; i >= 0 && len(out) < limit; i-- {
		out = append(out, s.batches[i])
	}
	return out, nil
}
func (s *store) Apply(_ context.Context, _ string, r w.Request, hash []byte) (w.Batch, error) {
	s.calls++
	for _, b := range s.batches {
		if b.ID == r.ID {
			if !bytes.Equal(hash, s.hashes[r.ID]) {
				return w.Batch{}, w.ErrIdempotencyConflict
			}
			return b, nil
		}
	}
	if s.stale {
		for id, t := range s.board.Tasks {
			t.Version++
			s.board.Tasks[id] = t
		}
	}
	var inverse *w.Effects
	if r.UndoOfSeq > 0 {
		inverse = &s.batches[r.UndoOfSeq-1].Effects
	}
	n := int64(len(s.board.Tasks))
	effects, err := w.Plan(s.board, r.Ops, inverse, 1, func() (int64, error) { n++; return n, nil })
	if err != nil {
		return w.Batch{}, err
	}
	b := w.Batch{ID: r.ID, Actor: r.Actor, Seq: int64(len(s.batches) + 1), Effects: effects, UndoOfSeq: r.UndoOfSeq}
	s.hashes[r.ID] = hash
	s.batches = append(s.batches, b)
	for id := range effects.Before.Tasks {
		delete(s.board.Tasks, id)
	}
	for id := range effects.Before.Folders {
		delete(s.board.Folders, id)
	}
	for id, t := range effects.After.Tasks {
		s.board.Tasks[id] = t
	}
	for id, f := range effects.After.Folders {
		s.board.Folders[id] = f
	}
	for _, edge := range effects.Before.Edges {
		for i, current := range s.board.Edges {
			if current == edge {
				s.board.Edges = append(s.board.Edges[:i], s.board.Edges[i+1:]...)
				break
			}
		}
	}
	s.board.Edges = append(s.board.Edges, effects.After.Edges...)
	return b, nil
}

func (s *store) call(t *testing.T, name, args string) (a.Reply, error) {
	t.Helper()
	return a.New(app.New(s)).Call(t.Context(), "user", "Agent", name, json.RawMessage(args))
}
func (s *store) write(t *testing.T, name, args string) a.Reply {
	t.Helper()
	reply, err := s.call(t, name, args)
	if err != nil || reply.Seq == nil || reply.Text == "" {
		t.Fatalf("%s: %+v %v", name, reply, err)
	}
	return reply
}
func (s *store) reject(t *testing.T, name, args, code string) *a.ToolError {
	t.Helper()
	_, err := s.call(t, name, args)
	te, ok := err.(*a.ToolError)
	if !ok || te.Code != code {
		t.Fatalf("%s %s: expected %s, got %+v", name, args, code, err)
	}
	return te
}
func TestBasicWrites(t *testing.T) {
	s := newStore()
	s.write(t, "mkdir", `{"path":"/A/B"}`)
	for _, args := range []string{`{"path":"/A/B"}`, `{"path":"/"}`} {
		s.reject(t, "mkdir", args, "CONFLICT")
	}
	s.write(t, "add", `{"title":"first"}`)
	s.write(t, "add", `{"title":"last"}`)
	args := `{"title":"middle","folder":"/A/C","after":1,"before":["#2"],"start_date":"2030-01-01","due_from":"2030-01-02 12:00","due":"2030-01-03 14:00","request_id":"` + uuid + `"}`
	r := s.write(t, "add", args)
	id := r.Data.(object)["task_id"].(string)
	task := s.board.Tasks[id]
	if len(s.board.Folders) != 3 || a.FolderPath(s.board, task.FolderID) != "/A/C" || task.DueFrom != "2030-01-02T12:00" || task.Due != "2030-01-03T14:00" || len(s.board.Edges) != 2 || s.board.Edges[0].AfterID != id || s.board.Edges[1].BeforeID != id {
		t.Fatal(s.board)
	}
	if *s.write(t, "add", args).Seq != 4 || len(s.batches) != 4 || s.batches[3].Actor != "Agent" {
		t.Fatal(s.batches)
	}
	s.reject(t, "add", `{"title":"other","request_id":"`+uuid+`"}`, "IDEMPOTENCY_CONFLICT")
	s.reject(t, "add", `{"title":"bad","due":"2030-02-30"}`, "INVALID_ARGUMENT")
}
func TestSurgicalEdit(t *testing.T) {
	s := newStore()
	id := s.write(t, "add", `{"title":"A","folder":"/A","description":"one two two","start_date":"2030-01-01","due":"2030-01-02"}`).Data.(object)["task_id"].(string)
	for _, old := range []string{"zero", "two"} {
		s.reject(t, "edit", `{"task":1,"replace":{"old":"`+old+`","new":"x"}}`, "CONFLICT")
	}
	s.reject(t, "edit", `{"task":1,"description":"x","replace":{"old":"one","new":"x"}}`, "INVALID_ARGUMENT")
	args := `{"task":1,"replace":{"old":"one","new":"three"},"start_date":null,"due":"","folder":"/","request_id":"` + uuid + `"}`
	s.write(t, "edit", args)
	s.write(t, "edit", args)
	s.write(t, "edit", `{"task":1,"append":"!"}`)
	task := s.board.Tasks[id]
	if task.Version != 3 || task.Title != "A" || task.Description != "three two two!" || task.StartDate != "" || task.Due != "" || task.FolderID != "" {
		t.Fatal(task)
	}
	s.stale = true
	s.reject(t, "edit", `{"task":1,"replace":{"old":"three","new":"x"}}`, "CONFLICT")
}

func TestTaskExtendedFieldsWriteAndClear(t *testing.T) {
	s := newStore()
	r := s.write(t, "add", `{
		"title":"Deep work",
		"priority":"high",
		"estimate_min":45,
		"scheduled_date":"2030-01-02",
		"scheduled_start_min":540,
		"scheduled_duration_min":60,
		"due":"2030-01-03 14:00",
		"reminder":{"lead_minutes":30}
	}`)
	id := r.Data.(object)["task_id"].(string)
	task := s.board.Tasks[id]
	if task.Priority != "high" || task.EstimateMin == nil || *task.EstimateMin != 45 ||
		task.ScheduledDate != "2030-01-02" || task.ScheduledStartMin == nil || *task.ScheduledStartMin != 540 ||
		task.ScheduledDurationMin == nil || *task.ScheduledDurationMin != 60 ||
		task.Reminder == nil || task.Reminder.LeadMinutes == nil || *task.Reminder.LeadMinutes != 30 {
		t.Fatalf("unexpected task after add: %+v", task)
	}

	// Pause task so block_note persists under workspace domain rules.
	s.write(t, "pause", `{"task":1}`)
	s.write(t, "edit", `{"task":1,"block_note":"waiting on review","priority":"medium","reminder":{}}`)
	task = s.board.Tasks[id]
	if !task.Paused || task.BlockNote != "waiting on review" || task.Priority != "medium" ||
		task.Reminder == nil || task.Reminder.LeadMinutes != nil {
		t.Fatalf("unexpected task after edit: %+v", task)
	}

	// Clearing scheduled_date clears timeboxing; clearing due clears reminder; clearing priority/estimate/block_note works.
	s.write(t, "edit", `{
		"task":1,
		"priority":null,
		"estimate_min":null,
		"scheduled_date":null,
		"block_note":"",
		"due":null
	}`)
	task = s.board.Tasks[id]
	if task.Priority != "" || task.EstimateMin != nil || task.ScheduledDate != "" ||
		task.ScheduledStartMin != nil || task.ScheduledDurationMin != nil ||
		task.BlockNote != "" || task.Due != "" || task.Reminder != nil {
		t.Fatalf("expected cleared fields, got: %+v", task)
	}

	// Explicit reminder:null also clears reminder while keeping due.
	s.write(t, "edit", `{"task":1,"due":"2030-01-04","reminder":{"lead_minutes":0}}`)
	if s.board.Tasks[id].Reminder == nil || *s.board.Tasks[id].Reminder.LeadMinutes != 0 {
		t.Fatalf("expected zero lead_minutes reminder: %+v", s.board.Tasks[id])
	}
	s.write(t, "edit", `{"task":1,"reminder":null}`)
	if s.board.Tasks[id].Reminder != nil || s.board.Tasks[id].Due != "2030-01-04" {
		t.Fatalf("expected reminder cleared with due preserved: %+v", s.board.Tasks[id])
	}

	// Boundary and validation errors.
	for _, bad := range []string{
		`{"title":"x","priority":"urgent"}`,
		`{"title":"x","priority":1}`,
		`{"title":"x","estimate_min":0}`,
		`{"title":"x","estimate_min":1441}`,
		`{"title":"x","estimate_min":1.5}`,
		`{"title":"x","estimate_min":"30"}`,
		`{"title":"x","scheduled_date":"2030-02-30"}`,
		`{"title":"x","scheduled_date":"2030-01-02 10:00"}`,
		`{"title":"x","scheduled_start_min":60,"scheduled_duration_min":30}`,
		`{"title":"x","scheduled_date":"2030-01-02","scheduled_start_min":60}`,
		`{"title":"x","scheduled_date":"2030-01-02","scheduled_duration_min":30}`,
		`{"title":"x","scheduled_date":"2030-01-02","scheduled_start_min":-1,"scheduled_duration_min":30}`,
		`{"title":"x","scheduled_date":"2030-01-02","scheduled_start_min":1440,"scheduled_duration_min":30}`,
		`{"title":"x","scheduled_date":"2030-01-02","scheduled_start_min":60,"scheduled_duration_min":0}`,
		`{"title":"x","scheduled_date":"2030-01-02","scheduled_start_min":60,"scheduled_duration_min":1441}`,
		`{"title":"x","block_note":"bad\u0000note"}`,
		`{"title":"x","block_note":123}`,
		`{"title":"x","reminder":{"lead_minutes":15}}`,
		`{"title":"x","due":"2030-01-02","reminder":{"lead_minutes":-1}}`,
		`{"title":"x","due":"2030-01-02","reminder":{"lead_minutes":40321}}`,
		`{"title":"x","due":"2030-01-02","reminder":{"unknown":1}}`,
		`{"title":"x","due":"2030-01-02","reminder":"15"}`,
	} {
		s.reject(t, "add", bad, "INVALID_ARGUMENT")
	}
}
