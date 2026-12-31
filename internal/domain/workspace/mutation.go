package domainworkspace

import (
	"cmp"
	"maps"
	"reflect"
	"slices"
	"strings"
	"time"

	g "github.com/pluto-han/taskflow/internal/domain/graph"
)

// Match PostgreSQL's canonical spelling so map keys cannot alias each other.
func ValidID(id string) bool {
	if len(id) != 36 {
		return false
	}
	for i, c := range id {
		switch i {
		case 8, 13, 18, 23:
			if c != '-' {
				return false
			}
		default:
			if !strings.ContainsRune("0123456789abcdef", c) {
				return false
			}
		}
	}
	return true
}

func clone(b g.Board) g.Board {
	return g.Board{Shares: maps.Clone(b.Shares), Assignees: maps.Clone(b.Assignees), Folders: maps.Clone(b.Folders), Tasks: maps.Clone(b.Tasks), Edges: slices.Clone(b.Edges), NextOrder: maps.Clone(b.NextOrder), Timezone: b.Timezone, Prefs: b.Prefs, PrefsVersion: b.PrefsVersion}
}

func validDate(d string, withTime bool) bool {
	if d == "" {
		return true
	}
	layout := time.DateOnly
	if withTime && len(d) > 10 {
		layout += "T15:04"
	}
	_, err := time.Parse(layout, d)
	return err == nil
}

func validate(b g.Board) error {
	names := map[[2]string]bool{}
	for _, f := range b.Folders {
		parent := f.ParentID
		if sh := b.Shares[f.ID]; sh.RootID == f.ID && sh.Role != "owner" {
			parent = "shared:" + f.ID
		}
		key := [2]string{parent, f.Name}
		if names[key] {
			return ErrConflict
		}
		names[key] = true
		if strings.TrimSpace(f.Name) == "" || strings.Contains(f.Name, "/") || g.ValidateSortKey(f.SortKey) != nil || !slices.Contains([]string{"manual", "due", "start", "created"}, f.SortMode) {
			return ErrInvalid
		}
	}
	for _, t := range b.Tasks {
		if r := t.Reminder; r != nil && (t.Due == "" || (r.LeadMinutes != nil && (*r.LeadMinutes < 0 || *r.LeadMinutes > 40320))) {
			return ErrInvalid
		}
		if strings.TrimSpace(t.Title) == "" || g.ValidateSortKey(t.SortKey) != nil || !slices.Contains([]string{"open", "done", "dropped"}, t.Status) || !validDate(t.StartDate, false) || !validDate(t.DueFrom, true) || !validDate(t.Due, true) {
			return ErrInvalid
		}
		if _, ok := b.Folders[t.FolderID]; t.FolderID != "" && !ok {
			return ErrInvalid
		}
	}
	for id, key := range b.NextOrder {
		if _, ok := b.Tasks[id]; !ok || g.ValidateSortKey(key) != nil {
			return ErrInvalid
		}
	}
	if _, err := b.Now(time.Time{}); err != nil {
		return ErrInvalid
	}
	return nil
}

func removeTask(b *g.Board, id string) {
	delete(b.Tasks, id)
	delete(b.Assignees, id)
	delete(b.NextOrder, id)
	b.Edges = slices.DeleteFunc(b.Edges, func(e g.Edge) bool { return e.BeforeID == id || e.AfterID == id })
}

func removeFolder(b *g.Board, id string) {
	delete(b.Folders, id)
	for k, f := range b.Folders {
		if f.ParentID == id {
			removeFolder(b, k)
		}
	}
	for k, t := range b.Tasks {
		if t.FolderID == id {
			removeTask(b, k)
		}
	}
}

func apply(b *g.Board, op Operation, now int64, number func() (int64, error)) error {
	f, t, e := op.Folder, op.Task, op.Edge
	oldFolder, hasFolder := b.Folders[f.ID]
	oldTask, hasTask := b.Tasks[t.ID]
	switch op.Type {
	case "create_folder", "update_folder":
		if !ValidID(f.ID) {
			return ErrInvalid
		}
		if hasFolder != (op.Type == "update_folder") {
			return ErrConflict
		}
		if hasFolder && op.ExpectedVersion > 0 && oldFolder.Version != op.ExpectedVersion {
			return ErrConflict
		}
		f.Version = oldFolder.Version + 1
		f.SortKey = cmp.Or(f.SortKey, oldFolder.SortKey, "a0")
		f.SortMode = cmp.Or(f.SortMode, oldFolder.SortMode, "manual")
		b.Folders[f.ID] = f
		for p := f.ParentID; p != ""; p = b.Folders[p].ParentID {
			if p == f.ID || b.Folders[p].ID == "" {
				return ErrInvalid
			}
		}
	case "delete_folder":
		if !hasFolder {
			return ErrInvalid
		}
		removeFolder(b, f.ID)
	case "create_task", "update_task":
		if !ValidID(t.ID) || t.BlockedAt < 0 || strings.ContainsRune(t.BlockNote, 0) {
			return ErrInvalid
		}
		if hasTask != (op.Type == "update_task") {
			return ErrConflict
		}
		if hasTask && op.ExpectedVersion > 0 && oldTask.Version != op.ExpectedVersion {
			return ErrConflict
		}
		if !t.Paused {
			t.BlockNote, t.BlockedAt = "", 0
		}
		t.Number, t.CreatedAt = oldTask.Number, oldTask.CreatedAt
		if !hasTask {
			n, err := number()
			if err != nil {
				return err
			}
			t.Number = n
			t.CreatedAt = now
		}
		t.Version = oldTask.Version + 1
		t.SortKey = cmp.Or(t.SortKey, oldTask.SortKey, "a0")
		t.Status = cmp.Or(t.Status, "open")
		switch {
		case !t.Closed():
			t.CompletedAt = 0
		case !hasTask || oldTask.Status != t.Status:
			t.CompletedAt = now
		default:
			t.CompletedAt = oldTask.CompletedAt
		}
		b.Tasks[t.ID] = t
	case "delete_task":
		if !hasTask {
			return ErrInvalid
		}
		removeTask(b, t.ID)
	case "add_dependency", "remove_dependency":
		if b.Tasks[e.BeforeID].ID == "" || b.Tasks[e.AfterID].ID == "" {
			return ErrInvalid
		}
		idx := slices.Index(b.Edges, e)
		if op.Type == "add_dependency" && idx < 0 {
			if path := g.FindPath(b.Edges, e.AfterID, e.BeforeID); path != nil {
				return &CycleError{path}
			}
			b.Edges = append(b.Edges, e)
		} else if op.Type == "remove_dependency" && idx >= 0 {
			b.Edges = slices.Delete(b.Edges, idx, idx+1)
		}
	case "set_task_assignees":
		if !hasTask || op.AssigneeIDs == nil {
			return ErrInvalid
		}
		if op.ExpectedVersion > 0 && op.ExpectedVersion != oldTask.Version {
			return ErrConflict
		}
		if b.Assignees == nil {
			b.Assignees = map[string][]string{}
		}
		ids := slices.Clone(op.AssigneeIDs)
		slices.Sort(ids)
		b.Assignees[t.ID] = ids
		oldTask.Version++
		b.Tasks[t.ID] = oldTask
	case "set_next_order":
		if !hasTask {
			return ErrInvalid
		}
		if op.SortKey == "" {
			delete(b.NextOrder, t.ID)
		} else {
			b.NextOrder[t.ID] = op.SortKey
		}
	case "set_prefs":
		if op.Prefs == nil || !op.Prefs.Valid() || op.ExpectedVersion < 0 {
			return ErrInvalidPrefs
		}
		if op.ExpectedVersion > 0 && op.ExpectedVersion != b.PrefsVersion {
			return ErrConflict
		}
		prefs := *op.Prefs
		b.Prefs = &prefs
		b.PrefsVersion++
	case "set_timezone":
		if op.Timezone == "" || op.Timezone == "Local" {
			return ErrInvalid
		}
		if _, err := time.LoadLocation(op.Timezone); err != nil {
			return ErrInvalid
		}
		b.Timezone = op.Timezone
	default:
		return ErrInvalid
	}
	return nil
}

func changed[T comparable](a, b map[string]T) map[string]T {
	out := map[string]T{}
	for k, v := range a {
		if other, ok := b[k]; !ok || v != other && !reflect.DeepEqual(v, other) {
			out[k] = v
		}
	}
	return out
}

func Difference(a, b g.Board) g.Board {
	d := g.Board{Folders: changed(a.Folders, b.Folders), Tasks: changed(a.Tasks, b.Tasks), NextOrder: changed(a.NextOrder, b.NextOrder), Edges: []g.Edge{}}
	d.Assignees = map[string][]string{}
	for id := range d.Tasks {
		d.Assignees[id] = a.Assignees[id]
	}
	if a.PrefsVersion != b.PrefsVersion {
		d.Prefs, d.PrefsVersion = a.Prefs, a.PrefsVersion
	}
	if a.Timezone != b.Timezone {
		d.Timezone = a.Timezone
	}
	seen := map[g.Edge]bool{}
	for _, e := range b.Edges {
		seen[e] = true
	}
	for _, e := range a.Edges {
		if !seen[e] {
			d.Edges = append(d.Edges, e)
		}
	}
	return d
}

func restore[T comparable](current, after, before map[string]T) bool {
	for id, v := range after {
		// Stored effects and live tasks decode optional minutes into distinct pointers.
		if !reflect.DeepEqual(current[id], v) {
			return false
		}
		delete(current, id)
	}
	for id, v := range before {
		if _, exists := current[id]; exists {
			return false
		}
		current[id] = v
	}
	return true
}

func undo(b *g.Board, e Effects) error {
	a, p := e.After, e.Before
	if !restore(b.Tasks, a.Tasks, p.Tasks) || !restore(b.Folders, a.Folders, p.Folders) || !restore(b.NextOrder, a.NextOrder, p.NextOrder) {
		return ErrUndoConflict
	}
	if b.Assignees == nil {
		b.Assignees = map[string][]string{}
	}
	for id := range a.Tasks {
		delete(b.Assignees, id)
	}
	for id, ids := range p.Assignees {
		b.Assignees[id] = ids
	}
	for id, f := range p.Folders {
		f.Version = max(f.Version, a.Folders[id].Version) + 1
		b.Folders[id] = f
	}
	for id, t := range p.Tasks {
		t.Version = max(t.Version, a.Tasks[id].Version) + 1
		b.Tasks[id] = t
	}
	if a.Prefs != nil {
		if b.PrefsVersion != a.PrefsVersion || *b.Prefs != *a.Prefs || p.Prefs == nil {
			return ErrUndoConflict
		}
		b.Prefs = p.Prefs
		b.PrefsVersion++
	}
	if a.Timezone != "" {
		if b.Timezone != a.Timezone {
			return ErrUndoConflict
		}
		b.Timezone = p.Timezone
	}
	for _, edge := range a.Edges {
		i := slices.Index(b.Edges, edge)
		if i < 0 {
			return ErrUndoConflict
		}
		b.Edges = slices.Delete(b.Edges, i, i+1)
	}
	b.Edges = append(b.Edges, p.Edges...)
	if validate(*b) != nil {
		return ErrUndoConflict
	}
	return nil
}

// Plan runs against the owner's locked state. Only committed changes are logged.
func Plan(current g.Board, ops []Operation, inverse *Effects, now int64, number func() (int64, error)) (Effects, error) {
	if current.Prefs == nil {
		prefs := g.DefaultWorkspacePrefs()
		current.Prefs = &prefs
	}
	b := clone(current)
	if inverse != nil {
		if err := undo(&b, *inverse); err != nil {
			return Effects{}, err
		}
	} else {
		for _, op := range ops {
			if err := apply(&b, op, now, number); err != nil {
				return Effects{}, err
			}
		}
		if err := validate(b); err != nil {
			return Effects{}, err
		}
	}
	before, after := Difference(current, b), Difference(b, current)
	// Edge and Next changes also invalidate stale task undos.
	touch := func(id string) {
		old, exists := current.Tasks[id]
		t, stillExists := b.Tasks[id]
		if exists && stillExists && old.Version == t.Version {
			t.Version++
			before.Tasks[id] = old
			after.Tasks[id] = t
		}
	}
	for _, part := range []g.Board{before, after} {
		for _, e := range part.Edges {
			touch(e.BeforeID)
			touch(e.AfterID)
		}
		for id := range part.NextOrder {
			if current.Shares[current.Tasks[id].FolderID].RootID == "" {
				touch(id)
			}
		}
	}
	for id := range before.Tasks {
		before.Assignees[id] = current.Assignees[id]
	}
	for id := range after.Tasks {
		after.Assignees[id] = b.Assignees[id]
	}
	return Effects{Before: before, After: after}, nil
}
