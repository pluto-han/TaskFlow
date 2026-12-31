package applicationagenttools

import (
	"context"
	"fmt"
	"slices"
	"strconv"
	"strings"
	"time"

	g "github.com/pluto-han/taskflow/internal/domain/graph"
	w "github.com/pluto-han/taskflow/internal/domain/workspace"
)

func objects(args object, key string) ([]object, error) {
	raw, present := args[key]
	if !present {
		return nil, nil
	}
	list, ok := raw.([]any)
	if !ok {
		return nil, invalid(key + " must be an array")
	}
	out := make([]object, len(list))
	for i, value := range list {
		item, ok := value.(object)
		if !ok {
			return nil, invalid(key + " must contain objects")
		}
		out[i] = item
	}
	return out, nil
}

func (p *writePlan) planFolders(args object) error {
	folders, err := objects(args, "folders")
	if err != nil {
		return err
	}
	// Process explicit parents before their children, preserving their metadata.
	declarations := map[string]g.Folder{}
	paths := []string{}
	for _, item := range folders {
		path, _ := item["path"].(string)
		_, local := splitPath(path)
		if _, err := ParseFolderPath(local); err != nil {
			return err
		}
		if _, exists := declarations[path]; exists {
			return conflict("duplicate folder path")
		}
		var f g.Folder
		for key, dst := range map[string]*string{"description": &f.Description, "color": &f.Color, "icon": &f.Icon, "sort_mode": &f.SortMode} {
			*dst, err = option(item, key, "")
			if err != nil {
				return err
			}
		}
		if _, ok := item["sort_mode"]; ok && !slices.Contains([]string{"manual", "due", "start", "created"}, f.SortMode) {
			return invalid("invalid sort_mode")
		}
		declarations[path] = f
		paths = append(paths, path)
	}
	slices.Sort(paths)
	for _, path := range paths {
		f := declarations[path]
		if f == (g.Folder{}) {
			if _, err := p.folder(path, nil); err != nil {
				return err
			}
		} else if _, err := p.folder(path, &f); err != nil {
			return err
		}
	}
	return nil
}

func (p *writePlan) planTasks(args object) (map[string]string, error) {
	tasks, err := objects(args, "tasks")
	if err != nil {
		return nil, err
	}
	locals := map[string]string{}
	refs := map[string]string{}
	ids := make([]string, len(tasks))
	for i, item := range tasks {
		id := p.entityID(fmt.Sprintf("task:%d", i))
		ids[i] = id
		if raw, exists := item["ref"]; exists {
			ref, _ := raw.(string)
			_, numberErr := strconv.ParseInt(ref, 10, 64)
			if strings.TrimSpace(ref) == "" || qualifiedRef.MatchString(ref) || strings.HasPrefix(ref, "#") || numberErr == nil || w.ValidID(ref) {
				return nil, invalid("local ref must be a nonempty name distinct from task references")
			}
			if _, duplicate := locals[ref]; duplicate {
				return nil, invalid("duplicate local ref: " + ref)
			}
			locals[ref], refs[id] = id, ref
		}
		if err := p.createTask(item, id); err != nil {
			return nil, err
		}
	}
	// Resolve links only after every local ref exists, including forward references.
	resolve := func(raw any) (string, error) {
		if name, ok := raw.(string); ok && locals[name] != "" {
			return locals[name], nil
		}
		return ResolveTaskRef(p.board, raw)
	}
	for i, item := range tasks {
		for _, key := range []string{"before", "after"} {
			if raw, present := item[key]; present {
				if _, ok := raw.([]any); !ok {
					return nil, invalid(key + " must be an array")
				}
			}
		}
		if err := p.links(ids[i], item, resolve); err != nil {
			return nil, err
		}
	}
	edges, err := objects(args, "edges")
	if err != nil {
		return nil, err
	}
	for _, item := range edges {
		before, err := resolve(item["before"])
		if err != nil {
			return nil, err
		}
		after, err := resolve(item["after"])
		if err != nil {
			return nil, err
		}
		p.ops = append(p.ops, w.Operation{Type: "add_dependency", Edge: g.Edge{BeforeID: before, AfterID: after}})
	}
	return refs, nil
}

func planError(board g.Board, refs map[string]string, err error) error {
	mapped := mapWorkspaceError(board, err)
	if te, ok := mapped.(*ToolError); ok && len(te.CyclePath) > 0 {
		var labels []string
		for _, id := range te.CyclePath {
			if ref := refs[id]; ref != "" {
				labels = append(labels, id, ref)
			}
		}
		te.Message = strings.NewReplacer(labels...).Replace(te.Message)
	}
	return mapped
}

func (e *Executor) apply(ctx context.Context, user, actor string, args object) (Reply, error) {
	dry, err := option(args, "dry_run", false)
	if err != nil {
		return Reply{}, err
	}
	p, err := e.prepare(ctx, user, args)
	if err != nil {
		return Reply{}, err
	}
	before := p.board
	if before.Folders == nil {
		before.Folders = map[string]g.Folder{}
	}
	if before.Tasks == nil {
		before.Tasks = map[string]g.Task{}
	}
	p.board.Folders = patched(before.Folders, nil, nil)
	if err := p.planFolders(args); err != nil {
		return Reply{}, err
	}
	refs, err := p.planTasks(args)
	if err != nil {
		return Reply{}, err
	}
	if err := p.checkAccess(); err != nil {
		return Reply{}, err
	}
	if len(p.ops) == 0 {
		return Reply{}, invalid("plan has no operations")
	}
	now := time.Now()
	var number int64
	for _, task := range before.Tasks {
		number = max(number, task.Number)
	}
	effects, err := w.Plan(before, p.ops, nil, now.UnixMilli(), func() (int64, error) { number++; return number, nil })
	if err != nil {
		return Reply{}, planError(before, refs, err)
	}
	var seq *int64
	if !dry {
		batch, err := e.service.MutateAs(ctx, user, actor, p.requestID, p.ops)
		if err != nil {
			return Reply{}, planError(before, refs, err)
		}
		effects, seq = batch.Effects, &batch.Seq
	}
	reply, err := planResult(withEffects(before, effects), p.ops, refs, dry, now)
	reply.Seq = seq
	return reply, err
}

func planResult(b g.Board, ops []w.Operation, refs map[string]string, dry bool, now time.Time) (Reply, error) {
	view, err := b.Now(now)
	if err != nil {
		return Reply{}, err
	}
	snap := w.Snapshot{Board: b, View: view}
	folders, tasks, edges, ready := []object{}, []object{}, []object{}, []object{}
	assigned := object{}
	for _, op := range ops {
		switch op.Type {
		case "create_folder":
			f := b.Folders[op.Folder.ID]
			item := folderItem(b, f.ID)
			item["color"], item["icon"], item["sort_mode"] = f.Color, f.Icon, f.SortMode
			folders = append(folders, item)
		case "create_task":
			id := op.Task.ID
			item := taskItem(snap, id)
			t := b.Tasks[id]
			item["description"], item["start_date"], item["due_from"] = t.Description, t.StartDate, t.DueFrom
			if ref := refs[id]; ref != "" {
				item["local_ref"] = ref
				assigned[ref] = item["ref"]
			}
			tasks = append(tasks, item)
			if view.Summary[id].Status == "ready" {
				ready = append(ready, taskRef(snap, id))
			}
		case "add_dependency":
			edges = append(edges, object{"before": taskLabel(b, op.Edge.BeforeID), "after": taskLabel(b, op.Edge.AfterID)})
		}
	}
	return result(object{"dry_run": dry, "folders": folders, "tasks": tasks, "edges": edges, "ready": ready, "refs": assigned})
}
