package interfaceshttpworkspace

import (
	"encoding/json"

	"github.com/gin-gonic/gin"
	g "github.com/pluto-han/taskflow/internal/domain/graph"
	w "github.com/pluto-han/taskflow/internal/domain/workspace"
)

type folder struct {
	ID             string `json:"id"`
	ParentID       string `json:"parent_id"`
	Name           string `json:"name"`
	Color          string `json:"color"`
	Icon           string `json:"icon"`
	Description    string `json:"description"`
	SortMode       string `json:"sort_mode"`
	SortKey        string `json:"sort_key"`
	Archived       bool   `json:"archived"`
	HiddenFromNext bool   `json:"hidden_from_next"`
	Pinned         bool   `json:"pinned"`
	Version        int64  `json:"version"`
}

type task struct {
	ID                   string `json:"id"`
	FolderID             string `json:"folder_id"`
	Title                string `json:"title"`
	Description          string `json:"description"`
	SortKey              string `json:"sort_key"`
	Status               string `json:"status"`
	StartDate            string `json:"start_date"`
	DueFrom              string `json:"due_from"`
	Due                  string `json:"due"`
	Paused               bool   `json:"paused"`
	Archived             bool   `json:"archived"`
	Number               int64  `json:"number"`
	CreatedAt            int64  `json:"created_at"`
	CompletedAt          int64  `json:"completed_at"`
	Version              int64  `json:"version"`
	Priority             string `json:"priority"`
	EstimateMin          *int   `json:"estimate_min,omitempty"`
	ScheduledDate        string `json:"scheduled_date,omitempty"`
	ScheduledStartMin    *int   `json:"scheduled_start_min,omitempty"`
	ScheduledDurationMin *int   `json:"scheduled_duration_min,omitempty"`
}

// A missing priority defaults to empty, but an explicit null is not a string.
type priorityInput string

func (p *priorityInput) UnmarshalJSON(data []byte) error {
	if string(data) == "null" || json.Unmarshal(data, (*string)(p)) != nil {
		return w.ErrInvalidPriority
	}
	return nil
}

type scheduledDateInput string

func (d *scheduledDateInput) UnmarshalJSON(data []byte) error {
	if string(data) == "null" || json.Unmarshal(data, (*string)(d)) != nil {
		return w.ErrInvalidTimeboxing
	}
	return nil
}

type taskInput struct {
	task
	Priority      priorityInput      `json:"priority"`
	ScheduledDate scheduledDateInput `json:"scheduled_date"`
}

type edge struct {
	BeforeID string `json:"before_id"`
	AfterID  string `json:"after_id"`
}

type operation struct {
	ExpectedVersion int64     `json:"expected_version,omitempty"`
	Type            string    `json:"type"`
	Folder          folder    `json:"folder"`
	Task            taskInput `json:"task"`
	Edge            edge      `json:"edge"`
	Timezone        string    `json:"timezone"`
	SortKey         string    `json:"sort_key"`
}

type request struct {
	ID  string      `json:"id"`
	Ops []operation `json:"ops"`
}

func (r request) operations() []w.Operation {
	ops := make([]w.Operation, len(r.Ops))
	for i, o := range r.Ops {
		t := g.Task(o.Task.task)
		t.Priority = string(o.Task.Priority)
		t.ScheduledDate = string(o.Task.ScheduledDate)
		ops[i] = w.Operation{Type: o.Type, ExpectedVersion: o.ExpectedVersion, Folder: g.Folder(o.Folder), Task: t, Edge: g.Edge(o.Edge), Timezone: o.Timezone, SortKey: o.SortKey}
	}
	return ops
}

func boardDTO(b g.Board) gin.H {
	folders := map[string]folder{}
	tasks := map[string]task{}
	edges := make([]edge, len(b.Edges))
	for k, v := range b.Folders {
		folders[k] = folder(v)
	}
	for k, v := range b.Tasks {
		tasks[k] = task(v)
	}
	for i, v := range b.Edges {
		edges[i] = edge(v)
	}
	nextOrder := map[string]string{}
	for k, v := range b.NextOrder {
		nextOrder[k] = v
	}
	return gin.H{"folders": folders, "tasks": tasks, "edges": edges, "next_order": nextOrder, "timezone": b.Timezone}
}

func snapshotDTO(s w.Snapshot) gin.H {
	out := boardDTO(s.Board)
	out["seq"] = s.Seq
	out["next_tasks"] = s.View.NextTasks
	summary := map[string]gin.H{}
	for id, v := range s.View.Summary {
		summary[id] = gin.H{"status": v.Status, "not_started": v.NotStarted, "waiting_on": v.WaitingOn, "unlocks": v.Unlocks, "steps": gin.H{"step": v.Steps.Step, "total": v.Steps.Total}, "effective_deadline": v.EffectiveDeadline}
	}
	out["summary"] = summary
	return out
}

func batchDTO(b w.Batch) gin.H {
	return gin.H{"id": b.ID, "actor": b.Actor, "seq": b.Seq, "created_at": b.CreatedAt, "undo_of_seq": b.UndoOfSeq, "effects": gin.H{"before": boardDTO(b.Effects.Before), "after": boardDTO(b.Effects.After)}}
}

func batchesDTO(bs []w.Batch) []gin.H {
	out := make([]gin.H, len(bs))
	for i, b := range bs {
		out[i] = batchDTO(b)
	}
	return out
}

func tokenDTO(t w.Token) gin.H {
	return gin.H{"id": t.ID, "name": t.Name, "scope": t.Scope, "created_at": t.CreatedAt, "last_used_at": t.LastUsedAt, "revoked_at": t.RevokedAt, "expires_at": t.ExpiresAt}
}

type errorDetail struct {
	Code      string   `json:"code"`
	Message   string   `json:"message"`
	CyclePath []string `json:"cycle_path,omitempty"`
}
