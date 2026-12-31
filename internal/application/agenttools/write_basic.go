package applicationagenttools

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	app "github.com/pluto-han/taskflow/internal/application/workspace"
	"maps"
	"slices"
	"strconv"
	"strings"

	g "github.com/pluto-han/taskflow/internal/domain/graph"
	w "github.com/pluto-han/taskflow/internal/domain/workspace"
)

func mapWorkspaceError(b g.Board, err error) error {
	var cycle *w.CycleError
	if errors.As(err, &cycle) {
		labels := []string{}
		for _, id := range cycle.Path {
			label := id
			if t, ok := b.Tasks[id]; ok {
				label = fmt.Sprintf("#%d", t.Number)
			}
			labels = append(labels, label)
		}
		return &ToolError{Code: "CYCLE_DETECTED", Status: 400, Message: "Dependency cycle: " + strings.Join(labels, " -> "), CyclePath: cycle.Path}
	}
	for _, m := range []struct {
		cause  error
		code   string
		status int
	}{
		{w.ErrConflict, "CONFLICT", 409},
		{w.ErrIdempotencyConflict, "IDEMPOTENCY_CONFLICT", 409},
		{w.ErrUndoConflict, "UNDO_CONFLICT", 409},
		{w.ErrInvalid, "INVALID_REQUEST", 400},
		{w.ErrForbidden, "FORBIDDEN", 403},
		{w.ErrInvalidPriority, "INVALID_ARGUMENT", 400},
		{w.ErrInvalidTimeboxing, "INVALID_ARGUMENT", 400},
		{w.ErrReadOnlyToken, "READ_ONLY_TOKEN", 403},
		{w.ErrUnauthorized, "UNAUTHORIZED", 401},
	} {
		if errors.Is(err, m.cause) {
			return &ToolError{Code: m.code, Status: m.status, Message: m.cause.Error()}
		}
	}
	return err
}

type writePlan struct {
	board           g.Board
	user, requestID string
	ops             []w.Operation
}

func requestID(args object) (string, error) {
	raw, err := option(args, "request_id", "")
	if err != nil {
		return "", err
	}
	return NormalizeRequestID(raw)
}

func (e *Executor) prepare(ctx context.Context, user string, args object) (*writePlan, error) {
	id, err := requestID(args)
	if err != nil {
		return nil, err
	}
	snap, err := e.service.Snapshot(ctx, user)
	if err != nil {
		return nil, mapWorkspaceError(snap.Board, err)
	}
	// Rebuild versioned operations on retries. MutateAs still verifies the
	// operation hash under the owner lock, including for a reused request ID.
	if args["request_id"] == id && snap.Seq > 0 {
		history, err := e.service.History(ctx, user, 500)
		if err != nil {
			return nil, mapWorkspaceError(snap.Board, err)
		}
		for i, b := range history {
			if b.ID == id && b.Seq <= snap.Seq {
				for _, change := range history[:i+1] {
					if change.Seq <= snap.Seq {
						snap.Board = withEffects(snap.Board, w.Effects{Before: change.Effects.After, After: change.Effects.Before})
					}
				}
				break
			}
		}
	}
	return &writePlan{board: snap.Board, user: user, requestID: id}, nil
}

func (e *Executor) write(run func(*writePlan, object) (object, error)) handler {
	return func(ctx context.Context, user, actor string, args object) (Reply, error) {
		p, err := e.prepare(ctx, user, args)
		if err != nil {
			return Reply{}, err
		}
		p.board.Folders = patched(p.board.Folders, nil, nil)
		data, err := run(p, args)
		if err != nil {
			return Reply{}, err
		}
		if err := p.checkAccess(); err != nil {
			return Reply{}, err
		}
		batch, err := e.service.MutateAs(ctx, user, actor, p.requestID, p.ops)
		if err != nil {
			return Reply{}, mapWorkspaceError(p.board, err)
		}
		if taskID, ok := data["task_id"].(string); ok {
			t := batch.Effects.After.Tasks[taskID]
			data["number"], data["ref"] = t.Number, taskLabel(batch.Effects.After, taskID)
		}
		reply, err := result(data)
		reply.Seq = &batch.Seq
		return reply, err
	}
}

func patched[T any](current, before, after map[string]T) map[string]T {
	out := make(map[string]T, len(current))
	maps.Copy(out, current)
	for id := range before {
		delete(out, id)
	}
	maps.Copy(out, after)
	return out
}

func withEffects(b g.Board, e w.Effects) g.Board {
	b.Tasks = patched(b.Tasks, e.Before.Tasks, e.After.Tasks)
	b.Folders = patched(b.Folders, e.Before.Folders, e.After.Folders)
	b.NextOrder = patched(b.NextOrder, e.Before.NextOrder, e.After.NextOrder)
	b.Shares = patched(b.Shares, e.Before.Shares, e.After.Shares)
	b.Assignees = patched(b.Assignees, e.Before.Assignees, e.After.Assignees)
	b.Edges = slices.DeleteFunc(slices.Clone(b.Edges), func(edge g.Edge) bool { return slices.Contains(e.Before.Edges, edge) })
	b.Edges = append(b.Edges, e.After.Edges...)
	if e.After.Timezone != "" {
		b.Timezone = e.After.Timezone
	}
	return b
}

// Stable IDs keep creation operations identical across request retries.
func (p *writePlan) entityID(label string) string {
	h := sha256.Sum256([]byte(p.user + ":" + p.requestID + ":" + label))
	h[6] = h[6]&15 | 64
	h[8] = h[8]&63 | 128
	return fmt.Sprintf("%x-%x-%x-%x-%x", h[:4], h[4:6], h[6:8], h[8:10], h[10:16])
}

func (p *writePlan) folder(path string, leaf *g.Folder) (string, error) {
	if leaf == nil && w.ValidID(path) {
		return ResolveFolderRef(p.board, path)
	}
	owner, local := splitPath(path)
	parts, err := ParseFolderPath(local)
	if err != nil {
		return "", err
	}
	if leaf != nil && path == "/" {
		return "", conflict("root already exists")
	}
	parent, prefix := "", ""
	if owner != "" {
		prefix = "@" + owner
	}
	for _, name := range parts {
		prefix += "/" + name
		found := ""
		for id, f := range p.board.Folders {
			if f.ParentID == parent && f.Name == name && referenceOwner(p.board, id) == owner {
				if found != "" {
					return "", conflict("ambiguous folder path")
				}
				found = id
			}
		}
		if found != "" {
			if p.board.Shares[found].Role == "viewer" {
				return "", mapWorkspaceError(p.board, w.ErrForbidden)
			}
			if prefix == path && leaf != nil {
				return "", conflict("folder already exists")
			}
			parent = found
			continue
		}
		if parent == "" && owner != "" {
			return "", missing("folder")
		}
		var f g.Folder
		if prefix == path && leaf != nil {
			f = *leaf
		}
		f.ID, f.ParentID, f.Name = p.entityID("folder:"+prefix), parent, name
		p.ops = append(p.ops, w.Operation{Type: "create_folder", Folder: f})
		p.board.Folders[f.ID] = f
		if sh, ok := p.board.Shares[parent]; ok {
			p.board.Shares[f.ID] = sh
		}
		parent = f.ID
	}
	return parent, nil
}

func mkdir(p *writePlan, args object) (object, error) {
	path, _ := args["path"].(string)
	desc, err := option(args, "description", "")
	if err != nil {
		return nil, err
	}
	id, err := p.folder(path, &g.Folder{Description: desc})
	return object{"folder_id": id, "path": path}, err
}

func parseOptionalInt(args object, key string, minVal, maxVal int) (*int, bool, error) {
	raw, ok := args[key]
	if !ok {
		return nil, false, nil
	}
	if raw == nil {
		return nil, true, nil
	}
	number, ok := raw.(json.Number)
	if !ok {
		return nil, true, invalid(key + " must be an integer")
	}
	n, err := strconv.Atoi(number.String())
	if err != nil {
		return nil, true, invalid(key + " must be an integer")
	}
	if n < minVal || n > maxVal {
		return nil, true, invalid(fmt.Sprintf("%s must be between %d and %d", key, minVal, maxVal))
	}
	return &n, true, nil
}

func taskFields(t *g.Task, args object) error {
	var err error
	t.Title, err = option(args, "title", t.Title)
	if err != nil || strings.TrimSpace(t.Title) == "" {
		return invalid("title must be nonempty")
	}
	t.Description, err = option(args, "description", t.Description)
	if err != nil {
		return err
	}
	for _, field := range []struct {
		name  string
		value *string
	}{{"start_date", &t.StartDate}, {"due_from", &t.DueFrom}, {"due", &t.Due}} {
		raw, ok := args[field.name]
		if !ok {
			continue
		}
		if raw == nil || raw == "" {
			*field.value = ""
			if field.name == "due" {
				if _, hasReminder := args["reminder"]; !hasReminder {
					t.Reminder = nil
				}
			}
			continue
		}
		date, ok := raw.(string)
		if !ok {
			return invalid(field.name + " must be a string")
		}
		*field.value, err = NormalizeDate(date, field.name != "start_date")
		if err != nil {
			return err
		}
	}
	if raw, ok := args["priority"]; ok {
		if raw == nil || raw == "" {
			t.Priority = ""
		} else {
			p, ok := raw.(string)
			if !ok || !slices.Contains([]string{"low", "medium", "high"}, p) {
				return invalid("priority must be low, medium, high, or empty")
			}
			t.Priority = p
		}
	}
	if val, present, err := parseOptionalInt(args, "estimate_min", 1, 1440); err != nil {
		return err
	} else if present {
		t.EstimateMin = val
	}
	if raw, ok := args["scheduled_date"]; ok {
		if raw == nil || raw == "" {
			t.ScheduledDate = ""
			if _, hasStart := args["scheduled_start_min"]; !hasStart {
				t.ScheduledStartMin = nil
			}
			if _, hasDur := args["scheduled_duration_min"]; !hasDur {
				t.ScheduledDurationMin = nil
			}
		} else {
			date, ok := raw.(string)
			if !ok {
				return invalid("scheduled_date must be a string")
			}
			t.ScheduledDate, err = NormalizeDate(date, false)
			if err != nil {
				return err
			}
		}
	}
	if val, present, err := parseOptionalInt(args, "scheduled_start_min", 0, 1439); err != nil {
		return err
	} else if present {
		t.ScheduledStartMin = val
	}
	if val, present, err := parseOptionalInt(args, "scheduled_duration_min", 1, 1440); err != nil {
		return err
	} else if present {
		t.ScheduledDurationMin = val
	}
	if t.ScheduledDate == "" && (t.ScheduledStartMin != nil || t.ScheduledDurationMin != nil) {
		return invalid("scheduled_start_min and scheduled_duration_min require scheduled_date")
	}
	if (t.ScheduledStartMin == nil) != (t.ScheduledDurationMin == nil) {
		return invalid("scheduled_start_min and scheduled_duration_min must be set together")
	}
	if !app.ValidTimeboxing(*t) {
		return invalid("invalid task estimate or schedule")
	}
	if raw, ok := args["block_note"]; ok {
		if raw == nil || raw == "" {
			t.BlockNote = ""
		} else {
			note, ok := raw.(string)
			if !ok {
				return invalid("block_note must be a string")
			}
			if strings.ContainsRune(note, 0) {
				return invalid("block_note must not contain NUL bytes")
			}
			t.BlockNote = note
		}
	}
	if raw, ok := args["reminder"]; ok {
		if raw == nil {
			t.Reminder = nil
		} else {
			obj, ok := raw.(object)
			if !ok {
				return invalid("reminder must be an object or null")
			}
			for k := range obj {
				if k != "lead_minutes" {
					return invalid("unknown reminder field: " + k)
				}
			}
			lead, _, err := parseOptionalInt(obj, "lead_minutes", 0, 40320)
			if err != nil {
				return err
			}
			t.Reminder = &g.Reminder{LeadMinutes: lead}
		}
	}
	if t.Reminder != nil && t.Due == "" {
		return invalid("reminder requires due")
	}
	return nil
}

func (p *writePlan) createTask(args object, id string) error {
	t := g.Task{ID: id}
	if err := taskFields(&t, args); err != nil {
		return err
	}
	path, err := option(args, "folder", "/")
	if err != nil {
		return err
	}
	t.FolderID, err = p.folder(path, nil)
	if err != nil {
		return err
	}
	p.ops = append(p.ops, w.Operation{Type: "create_task", Task: t})
	return nil
}

func (p *writePlan) links(id string, args object, resolve func(any) (string, error)) error {
	for _, key := range []string{"after", "before"} {
		raw, ok := args[key]
		if !ok {
			continue
		}
		refs, ok := raw.([]any)
		if !ok {
			refs = []any{raw}
		}
		for _, ref := range refs {
			other, err := resolve(ref)
			if err != nil {
				return err
			}
			edge := g.Edge{BeforeID: other, AfterID: id}
			if key == "before" {
				edge.BeforeID, edge.AfterID = id, other
			}
			p.ops = append(p.ops, w.Operation{Type: "add_dependency", Edge: edge})
		}
	}
	return nil
}

func addTask(p *writePlan, args object) (object, error) {
	id := p.entityID("task")
	if err := p.createTask(args, id); err != nil {
		return nil, err
	}
	err := p.links(id, args, func(raw any) (string, error) { return ResolveTaskRef(p.board, raw) })
	return object{"task_id": id}, err
}

func editTask(p *writePlan, args object) (object, error) {
	id, err := ResolveTaskRef(p.board, args["task"])
	if err != nil {
		return nil, err
	}
	t := p.board.Tasks[id]
	if err := taskFields(&t, args); err != nil {
		return nil, err
	}
	if _, ok := args["folder"]; ok {
		t.FolderID, err = folderArg(p.board, args)
		if err != nil {
			return nil, err
		}
	}
	_, full := args["description"]
	raw, replace := args["replace"]
	_, appendText := args["append"]
	if full && (replace || appendText) {
		return nil, invalid("description cannot be combined with replace or append")
	}
	if replace {
		pair, _ := raw.(object)
		old, _ := pair["old"].(string)
		next, ok := pair["new"].(string)
		if old == "" || !ok {
			return nil, invalid("replace requires nonempty old and string new")
		}
		i := strings.Index(t.Description, old)
		if i < 0 || i != strings.LastIndex(t.Description, old) {
			return nil, conflict("expected exactly one match; call show and retry")
		}
		t.Description = strings.Replace(t.Description, old, next, 1)
	}
	suffix, err := option(args, "append", "")
	if err != nil {
		return nil, err
	}
	t.Description += suffix
	p.ops = append(p.ops, w.Operation{Type: "update_task", Task: t, ExpectedVersion: t.Version})
	return object{"task_id": id}, nil
}
