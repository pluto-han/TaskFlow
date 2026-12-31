package applicationagenttools

import (
	"cmp"
	"context"
	"encoding/json"
	"fmt"
	"maps"
	"slices"
	"strconv"

	g "github.com/pluto-han/taskflow/internal/domain/graph"
	w "github.com/pluto-han/taskflow/internal/domain/workspace"
)

func (e *Executor) read(run func(w.Snapshot, object) (Reply, error)) handler {
	return func(ctx context.Context, user, _ string, args object) (Reply, error) {
		snap, err := e.service.Snapshot(ctx, user)
		if err != nil {
			return Reply{}, err
		}
		reply, err := run(snap, args)
		if err != nil {
			return Reply{}, err
		}
		reply.Seq = &snap.Seq
		return reply, nil
	}
}

func result(data object) (Reply, error) {
	text, err := json.Marshal(data)
	return Reply{Text: string(text), Data: data}, err
}

func option[T string | bool](args object, key string, def T) (T, error) {
	v, exists := args[key]
	if !exists {
		return def, nil
	}
	value, ok := v.(T)
	if !ok {
		return def, invalid(fmt.Sprintf("%s must be a %T", key, def))
	}
	return value, nil
}

func readLimit(args object, def, max int) (int, error) {
	raw, ok := args["limit"]
	if !ok {
		return ParseLimit(nil, def, max)
	}
	number, ok := raw.(json.Number)
	n, err := strconv.Atoi(number.String())
	if !ok || err != nil {
		return 0, invalid("limit must be an integer")
	}
	return ParseLimit(&n, def, max)
}

func folderArg(b g.Board, args object) (string, error) {
	path, err := option(args, "folder", "/")
	if err != nil {
		return "", err
	}
	return ResolveFolderRef(b, path)
}

func folderItem(b g.Board, id string) object {
	f := b.Folders[id]
	return object{"id": id, "name": f.Name, "path": FolderPath(b, id), "description": f.Description, "archived": f.Archived, "hidden_from_next": f.HiddenFromNext}
}

func orderedFolders(b g.Board) map[string][]string {
	children := map[string][]string{}
	for id, f := range b.Folders {
		children[f.ParentID] = append(children[f.ParentID], id)
	}
	for _, ids := range children {
		slices.SortFunc(ids, func(i, j string) int {
			return cmp.Or(cmp.Compare(b.Folders[i].SortKey, b.Folders[j].SortKey), cmp.Compare(i, j))
		})
	}
	return children
}

func tree(s w.Snapshot, _ object) (Reply, error) {
	type counts struct{ open, ready int }
	totals := map[string]counts{}
	for id, t := range s.Board.Tasks {
		if t.Closed() {
			continue
		}
		c := totals[t.FolderID]
		c.open++
		if s.View.Summary[id].Status == "ready" {
			c.ready++
		}
		totals[t.FolderID] = c
	}
	sharedTasks := map[string][]object{}
	for _, id := range slices.Sorted(maps.Keys(s.Board.Tasks)) {
		t := s.Board.Tasks[id]
		if referenceOwner(s.Board, t.FolderID) != "" {
			sharedTasks[t.FolderID] = append(sharedTasks[t.FolderID], taskRef(s, id))
		}
	}
	children := orderedFolders(s.Board)
	var visit func(string) ([]object, counts)
	visit = func(parent string) ([]object, counts) {
		folders := []object{}
		total := totals[parent]
		for _, id := range children[parent] {
			nested, c := visit(id)
			item := folderItem(s.Board, id)
			if tasks := sharedTasks[id]; len(tasks) > 0 {
				item["tasks"] = tasks
			}
			item["children"], item["open"], item["ready"] = nested, c.open, c.ready
			folders = append(folders, item)
			total.open += c.open
			total.ready += c.ready
		}
		return folders, total
	}
	folders, total := visit("")
	root := totals[""]
	return result(object{"folders": folders, "open": total.open, "ready": total.ready, "unfiled": object{"open": root.open, "ready": root.ready}})
}

func taskRef(s w.Snapshot, id string) object {
	t := s.Board.Tasks[id]
	item := object{"id": id, "number": t.Number, "ref": taskLabel(s.Board, id), "title": t.Title, "status": s.View.Summary[id].Status}
	if s.Board.Shares[t.FolderID].RootID != "" {
		item["assignees"] = assignedHandles(s.Board, id)
	}
	return item
}

func intOrNil(v *int) any {
	if v == nil {
		return nil
	}
	return *v
}

func reminderOrNil(r *g.Reminder) any {
	if r == nil {
		return nil
	}
	out := object{}
	if r.LeadMinutes != nil {
		out["lead_minutes"] = *r.LeadMinutes
	}
	return out
}

func attachTaskMeta(item object, t g.Task) {
	item["priority"] = t.Priority
	item["estimate_min"] = intOrNil(t.EstimateMin)
	item["scheduled_date"] = t.ScheduledDate
	item["scheduled_start_min"] = intOrNil(t.ScheduledStartMin)
	item["scheduled_duration_min"] = intOrNil(t.ScheduledDurationMin)
	item["block_note"] = t.BlockNote
	item["reminder"] = reminderOrNil(t.Reminder)
}

func taskItem(s w.Snapshot, id string) object {
	t, summary := s.Board.Tasks[id], s.View.Summary[id]
	item := taskRef(s, id)
	item["folder_path"], item["due"] = FolderPath(s.Board, t.FolderID), t.Due
	attachTaskMeta(item, t)
	item["effective_deadline"], item["unlocks"] = summary.EffectiveDeadline, summary.Unlocks
	item["steps"] = object{"step": summary.Steps.Step, "total": summary.Steps.Total}
	return item
}

func next(s w.Snapshot, args object) (Reply, error) {
	folder, err := folderArg(s.Board, args)
	if err != nil {
		return Reply{}, err
	}
	limit, err := readLimit(args, 50, 500)
	if err != nil {
		return Reply{}, err
	}
	ids := SubtreeFolderIDs(s.Board, folder)
	tasks := []object{}
	for _, id := range s.View.NextTasks {
		if ids[s.Board.Tasks[id].FolderID] {
			tasks = append(tasks, taskItem(s, id))
			if len(tasks) == limit {
				break
			}
		}
	}
	return result(object{"tasks": tasks})
}

func list(s w.Snapshot, args object) (Reply, error) {
	b := s.Board
	folder, err := folderArg(b, args)
	if err != nil {
		return Reply{}, err
	}
	limit, err := readLimit(args, 50, 500)
	if err != nil {
		return Reply{}, err
	}
	closed, err := option(args, "include_closed", false)
	if err != nil {
		return Reply{}, err
	}
	folders := []object{}
	for _, id := range orderedFolders(b)[folder] {
		folders = append(folders, folderItem(b, id))
	}
	ids := b.FolderOpenTasks(folder)
	if closed && len(ids) < limit {
		var extra []string
		for id, t := range b.Tasks {
			if t.FolderID == folder && t.Closed() {
				extra = append(extra, id)
			}
		}
		slices.Sort(extra)
		ids = append(ids, extra...)
	}
	tasks := []object{}
	for _, id := range ids[:min(len(ids), limit)] {
		tasks = append(tasks, taskItem(s, id))
	}
	return result(object{"folders": folders, "tasks": tasks})
}
