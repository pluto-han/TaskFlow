package applicationagenttools

import (
	"cmp"
	"context"
	"fmt"
	"maps"
	"slices"
	"strings"

	g "github.com/pluto-han/taskflow/internal/domain/graph"
	w "github.com/pluto-han/taskflow/internal/domain/workspace"
)

func show(s w.Snapshot, args object) (Reply, error) {
	id, err := ResolveTaskRef(s.Board, args["task"])
	if err != nil {
		return Reply{}, err
	}
	t, v := s.Board.Tasks[id], s.View.Summary[id]
	item := taskRef(s, id)
	item["status"], item["description"], item["folder_path"] = t.Status, t.Description, FolderPath(s.Board, t.FolderID)
	item["paused"], item["archived"], item["version"] = t.Paused, t.Archived, t.Version
	item["start_date"], item["due_from"], item["due"] = t.StartDate, t.DueFrom, t.Due
	attachTaskMeta(item, t)
	item["summary"] = object{
		"status": v.Status, "not_started": v.NotStarted, "waiting_on": v.WaitingOn,
		"unlocks": v.Unlocks, "effective_deadline": v.EffectiveDeadline,
		"steps": object{"step": v.Steps.Step, "total": v.Steps.Total},
	}
	var before, after []string
	for _, edge := range s.Board.Edges {
		if edge.AfterID == id {
			before = append(before, edge.BeforeID)
		}
		if edge.BeforeID == id {
			after = append(after, edge.AfterID)
		}
	}
	refs := func(ids []string) []object {
		slices.Sort(ids)
		out := make([]object, 0, len(ids))
		for _, other := range ids {
			out = append(out, taskRef(s, other))
		}
		return out
	}
	item["before"], item["after"] = refs(before), refs(after)
	return result(item)
}

func search(s w.Snapshot, args object) (Reply, error) {
	query, _ := args["query"].(string)
	words := strings.Fields(strings.ToLower(query))
	if len(words) == 0 {
		return Reply{}, invalid("query must contain at least one word")
	}
	closed, err := option(args, "include_closed", false)
	if err != nil {
		return Reply{}, err
	}
	limit, err := readLimit(args, 50, 500)
	if err != nil {
		return Reply{}, err
	}
	matches := func(name, description string) bool {
		text := strings.ToLower(name + " " + description)
		for _, word := range words {
			if !strings.Contains(text, word) {
				return false
			}
		}
		return true
	}
	tasks, folders := []object{}, []object{}
	for _, id := range slices.Sorted(maps.Keys(s.Board.Tasks)) {
		t := s.Board.Tasks[id]
		if (closed || !t.Closed()) && matches(t.Title, t.Description) {
			tasks = append(tasks, taskItem(s, id))
			if len(tasks) == limit {
				break
			}
		}
	}
	for _, id := range slices.Sorted(maps.Keys(s.Board.Folders)) {
		if len(tasks)+len(folders) == limit {
			break
		}
		f := s.Board.Folders[id]
		if matches(f.Name, f.Description) {
			folders = append(folders, folderItem(s.Board, id))
		}
	}
	return result(object{"tasks": tasks, "folders": folders})
}

func graph(s w.Snapshot, args object) (Reply, error) {
	b := s.Board
	folder, err := folderArg(b, args)
	if err != nil {
		return Reply{}, err
	}
	format, err := option(args, "format", "text")
	if err != nil || format != "text" && format != "mermaid" {
		return Reply{}, invalid("format must be text or mermaid")
	}
	closed, err := option(args, "include_closed", false)
	if err != nil {
		return Reply{}, err
	}
	subtree := SubtreeFolderIDs(b, folder)
	selected := map[string]bool{}
	for id, t := range b.Tasks {
		if subtree[t.FolderID] && (closed || !t.Closed()) {
			selected[id] = true
		}
	}
	// Test membership against the original subtree, never the growing selection.
	var edges []g.Edge
	for _, edge := range b.Edges {
		a, z := b.Tasks[edge.BeforeID], b.Tasks[edge.AfterID]
		if !closed && (a.Closed() || z.Closed()) {
			continue
		}
		if subtree[a.FolderID] || subtree[z.FolderID] {
			selected[edge.BeforeID], selected[edge.AfterID] = true, true
			edges = append(edges, edge)
		}
	}
	slices.SortFunc(edges, func(a, b g.Edge) int {
		return cmp.Or(cmp.Compare(a.BeforeID, b.BeforeID), cmp.Compare(a.AfterID, b.AfterID))
	})
	ids := slices.Sorted(maps.Keys(selected))
	tasks, links := []object{}, []object{}
	for _, id := range ids {
		tasks = append(tasks, taskItem(s, id))
	}
	for _, edge := range edges {
		links = append(links, object{"before_id": edge.BeforeID, "after_id": edge.AfterID})
	}
	data := object{"tasks": tasks, "edges": links}
	if format == "text" {
		return result(data)
	}
	text := mermaid(b, ids, edges)
	data["mermaid"] = text
	return Reply{Text: text, Data: data}, nil
}

func mermaid(b g.Board, ids []string, edges []g.Edge) string {
	var out strings.Builder
	out.WriteString("flowchart LR\n")
	escape := strings.NewReplacer("#", "#35;", "\"", "#34;", "[", "#91;", "]", "#93;", "<", "#60;", ">", "#62;", "&", "#38;", "\\", "#92;", "`", "#96;")
	node := func(id string) string {
		t := b.Tasks[id]
		if referenceOwner(b, t.FolderID) != "" {
			return "shared_" + strings.ReplaceAll(id, "-", "")
		}
		return fmt.Sprintf("t%d", t.Number)
	}
	for _, id := range ids {
		t := b.Tasks[id]
		label := escape.Replace(strings.Join(strings.Fields(t.Title), " "))
		if handles := assignedHandles(b, id); len(handles) > 0 {
			label += " " + strings.Join(handles, ", ")
		}
		fmt.Fprintf(&out, "  %s[\"%s %s\"]\n", node(id), taskLabel(b, id), label)
	}
	for _, edge := range edges {
		fmt.Fprintf(&out, "  %s --> %s\n", node(edge.BeforeID), node(edge.AfterID))
	}
	return out.String()
}

// Updated rows occur on both sides of the effects, but count only once.
func changeCount[T any](before, after map[string]T) int {
	n := len(before)
	for id := range after {
		if _, ok := before[id]; !ok {
			n++
		}
	}
	return n
}

func (e *Executor) log(ctx context.Context, user, _ string, args object) (Reply, error) {
	limit, err := readLimit(args, 20, 100)
	if err != nil {
		return Reply{}, err
	}
	batches, err := e.service.History(ctx, user, limit)
	if err != nil {
		return Reply{}, err
	}
	entries := []object{}
	for _, batch := range batches {
		before, after := batch.Effects.Before, batch.Effects.After
		entries = append(entries, object{
			"seq": batch.Seq, "id": batch.ID, "actor": batch.Actor, "undo_of_seq": batch.UndoOfSeq, "created_at": batch.CreatedAt,
			"changes": object{"folders": changeCount(before.Folders, after.Folders), "tasks": changeCount(before.Tasks, after.Tasks), "edges": len(before.Edges) + len(after.Edges)},
		})
	}
	return result(object{"entries": entries})
}
