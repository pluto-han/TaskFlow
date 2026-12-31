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
	ID                   string      `json:"id"`
	FolderID             string      `json:"folder_id"`
	Title                string      `json:"title"`
	Description          string      `json:"description"`
	SortKey              string      `json:"sort_key"`
	Status               string      `json:"status"`
	StartDate            string      `json:"start_date"`
	DueFrom              string      `json:"due_from"`
	Due                  string      `json:"due"`
	Paused               bool        `json:"paused"`
	Archived             bool        `json:"archived"`
	Number               int64       `json:"number"`
	CreatedAt            int64       `json:"created_at"`
	CompletedAt          int64       `json:"completed_at"`
	Version              int64       `json:"version"`
	Priority             string      `json:"priority"`
	EstimateMin          *int        `json:"estimate_min,omitempty"`
	ScheduledDate        string      `json:"scheduled_date,omitempty"`
	ScheduledStartMin    *int        `json:"scheduled_start_min,omitempty"`
	ScheduledDurationMin *int        `json:"scheduled_duration_min,omitempty"`
	BlockNote            string      `json:"block_note"`
	BlockedAt            int64       `json:"blocked_at"`
	Reminder             *g.Reminder `json:"-"`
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

type reminder struct {
	LeadMinutes *int `json:"lead_minutes,omitempty"`
}
type ownership struct {
	OwnerID     string `json:"owner_id,omitempty"`
	OwnerHandle string `json:"owner_handle,omitempty"`
	ShareRootID string `json:"share_root_id,omitempty"`
	Role        string `json:"role,omitempty"`
}

func ownershipDTO(s g.Share) ownership { return ownership{s.OwnerID, s.OwnerHandle, s.RootID, s.Role} }

type folderOutput struct {
	folder
	ownership
	Members []gin.H `json:"members,omitempty"`
}
type taskOutput struct {
	ownership
	Assignees *[]string `json:"assignees,omitempty"`
	task
	Reminder *reminder `json:"reminder,omitempty"`
}
type taskInput struct {
	Reminder *reminder `json:"reminder,omitempty"`
	task
	Priority      priorityInput      `json:"priority"`
	ScheduledDate scheduledDateInput `json:"scheduled_date"`
}

type edge struct {
	BeforeID string `json:"before_id"`
	AfterID  string `json:"after_id"`
}

type workspacePrefs struct {
	WeekStart          string `json:"week_start"`
	TimeFormat         string `json:"time_format"`
	WorkStartMin       int    `json:"work_start_min"`
	WorkEndMin         int    `json:"work_end_min"`
	SnapMinutes        int    `json:"snap_minutes"`
	DefaultDurationMin int    `json:"default_duration_min"`
	ListDensity        string `json:"list_density"`
	RightPanelDefault  string `json:"right_panel_default"`
}

type prefsInput struct{ value *g.WorkspacePrefs }

func (p *prefsInput) UnmarshalJSON(data []byte) error {
	var fields map[string]json.RawMessage
	if json.Unmarshal(data, &fields) != nil || fields == nil {
		return w.ErrInvalidPrefs
	}
	// Decode only supplied keys so midnight (0) remains distinct from omission.
	v := g.DefaultWorkspacePrefs()
	targets := map[string]any{
		"week_start": &v.WeekStart, "time_format": &v.TimeFormat,
		"work_start_min": &v.WorkStartMin, "work_end_min": &v.WorkEndMin,
		"snap_minutes": &v.SnapMinutes, "default_duration_min": &v.DefaultDurationMin,
		"list_density": &v.ListDensity, "right_panel_default": &v.RightPanelDefault,
	}
	for key, raw := range fields {
		dst, ok := targets[key]
		if !ok || string(raw) == "null" || json.Unmarshal(raw, dst) != nil {
			return w.ErrInvalidPrefs
		}
	}
	p.value = &v
	return nil
}

type operation struct {
	TaskID          string     `json:"task_id"`
	AssigneeIDs     []string   `json:"assignee_ids"`
	Prefs           prefsInput `json:"prefs"`
	ExpectedVersion int64      `json:"expected_version,omitempty"`
	Type            string     `json:"type"`
	Folder          folder     `json:"folder"`
	Task            taskInput  `json:"task"`
	Edge            edge       `json:"edge"`
	Timezone        string     `json:"timezone"`
	SortKey         string     `json:"sort_key"`
}

type request struct {
	ID  string      `json:"id"`
	Ops []operation `json:"ops"`
}

func (r request) operations() []w.Operation {
	ops := make([]w.Operation, len(r.Ops))
	for i, o := range r.Ops {
		t := g.Task(o.Task.task)
		t.Reminder = (*g.Reminder)(o.Task.Reminder)
		t.Priority = string(o.Task.Priority)
		t.ScheduledDate = string(o.Task.ScheduledDate)
		if o.Type == "set_task_assignees" {
			t.ID = o.TaskID
		}
		ops[i] = w.Operation{AssigneeIDs: o.AssigneeIDs, Type: o.Type, Prefs: o.Prefs.value, ExpectedVersion: o.ExpectedVersion, Folder: g.Folder(o.Folder), Task: t, Edge: g.Edge(o.Edge), Timezone: o.Timezone, SortKey: o.SortKey}
	}
	return ops
}

func boardDTO(b g.Board) gin.H {
	folders := map[string]folderOutput{}
	tasks := map[string]taskOutput{}
	edges := make([]edge, len(b.Edges))
	for k, v := range b.Folders {
		sh := b.Shares[k]
		f := folderOutput{folder: folder(v), ownership: ownershipDTO(sh)}
		for _, m := range sh.Members {
			f.Members = append(f.Members, gin.H{"user_id": m.UserID, "handle": m.Handle, "role": m.Role, "assigned_count": m.AssignedCount})
		}
		folders[k] = f
	}
	for k, v := range b.Tasks {
		sh := b.Shares[v.FolderID]
		t := taskOutput{task: task(v), Reminder: (*reminder)(v.Reminder), ownership: ownershipDTO(sh)}
		if sh.RootID != "" {
			ids := append([]string{}, b.Assignees[k]...)
			t.Assignees = &ids
		}
		tasks[k] = t
	}
	for i, v := range b.Edges {
		edges[i] = edge(v)
	}
	nextOrder := map[string]string{}
	for k, v := range b.NextOrder {
		nextOrder[k] = v
	}
	out := gin.H{"folders": folders, "tasks": tasks, "edges": edges, "next_order": nextOrder, "timezone": b.Timezone}
	if b.Prefs != nil {
		out["prefs"], out["prefs_version"] = workspacePrefs(*b.Prefs), b.PrefsVersion
	}
	return out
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
	out := gin.H{"id": b.ID, "actor": b.Actor, "seq": b.Seq, "created_at": b.CreatedAt, "undo_of_seq": b.UndoOfSeq, "effects": gin.H{"before": boardDTO(b.Effects.Before), "after": boardDTO(b.Effects.After)}}
	var events []gin.H
	for _, e := range b.Effects.Events {
		event := gin.H{"type": e.Type, "folder_id": e.FolderID}
		if e.Type == "access_revoked" {
			event["folder_ids"] = e.FolderIDs
			event["task_ids"] = e.TaskIDs
		} else {
			event["user_id"] = e.UserID
		}
		events = append(events, event)
	}
	if len(events) > 0 {
		out["events"] = events
	}
	return out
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
