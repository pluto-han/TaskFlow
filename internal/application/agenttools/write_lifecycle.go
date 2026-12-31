package applicationagenttools

import (
	"context"
	"maps"
	"slices"
	"time"

	g "github.com/pluto-han/taskflow/internal/domain/graph"
	w "github.com/pluto-han/taskflow/internal/domain/workspace"
)

func targets(b g.Board, args object, key string) (map[string]bool, error) {
	ids := map[string]bool{}
	var refs []any
	if raw, ok := args[key+"s"]; ok {
		list, ok := raw.([]any)
		if !ok || len(list) == 0 {
			return nil, invalid(key + "s must be a nonempty array")
		}
		refs = list
	}
	if raw, ok := args[key]; ok {
		refs = append(refs, raw)
	}
	for _, raw := range refs {
		var id string
		var err error
		if key == "task" {
			id, err = ResolveTaskRef(b, raw)
		} else {
			path, _ := raw.(string)
			if path == "" || path == "/" {
				return nil, invalid("expected a non-root folder")
			}
			id, err = ResolveFolderRef(b, path)
		}
		if err != nil {
			return nil, err
		}
		ids[id] = true
	}
	return ids, nil
}

func downstream(b g.Board, ids map[string]bool) {
	next := map[string][]string{}
	for _, edge := range b.Edges {
		next[edge.BeforeID] = append(next[edge.BeforeID], edge.AfterID)
	}
	queue := slices.Collect(maps.Keys(ids))
	for i := 0; i < len(queue); i++ {
		for _, id := range next[queue[i]] {
			if !ids[id] && !b.Tasks[id].Closed() {
				ids[id] = true
				queue = append(queue, id)
			}
		}
	}
}

func unlocked(before, after g.Board, now time.Time) ([]object, error) {
	old, err := before.Now(now)
	if err != nil {
		return nil, err
	}
	current, err := after.Now(now)
	if err != nil {
		return nil, err
	}
	items := []object{}
	for _, id := range slices.Sorted(maps.Keys(current.Summary)) {
		if old.Summary[id].Status == "waiting" && current.Summary[id].Status == "ready" {
			items = append(items, taskRef(w.Snapshot{Board: after, View: current}, id))
		}
	}
	return items, nil
}

func (p *writePlan) lifecycleOps(name string, args object) error {
	tasks, err := targets(p.board, args, "task")
	if err != nil {
		return err
	}
	folders, err := targets(p.board, args, "folder")
	if err != nil {
		return err
	}
	if len(tasks)+len(folders) == 0 {
		return invalid("select at least one target")
	}
	if len(folders) > 0 && name != "pause" && name != "resume" && name != "delete" {
		return invalid("only task targets allowed")
	}
	if name == "drop" {
		cascade, err := option(args, "with_after", false)
		if err != nil {
			return err
		}
		if cascade {
			downstream(p.board, tasks)
		}
	}
	for _, id := range slices.Sorted(maps.Keys(tasks)) {
		t := p.board.Tasks[id]
		op := w.Operation{Type: "update_task", ExpectedVersion: t.Version}
		switch name {
		case "done":
			t.Status = "done"
		case "drop":
			t.Status = "dropped"
		case "reopen":
			t.Status = "open"
		case "pause", "resume":
			t.Paused = name == "pause"
		case "delete":
			op.Type = "delete_task"
		}
		op.Task = t
		p.ops = append(p.ops, op)
	}
	for _, id := range slices.Sorted(maps.Keys(folders)) {
		f := p.board.Folders[id]
		op := w.Operation{Type: "update_folder", ExpectedVersion: f.Version}
		if name == "delete" {
			// Ancestor deletion includes every descendant folder.
			covered := false
			for parent := f.ParentID; parent != ""; parent = p.board.Folders[parent].ParentID {
				if folders[parent] {
					covered = true
					break
				}
			}
			if covered {
				continue
			}
			op.Type = "delete_folder"
		} else {
			f.Archived = name == "pause"
		}
		op.Folder = f
		p.ops = append(p.ops, op)
	}
	return nil
}

func (e *Executor) lifecycle(name string) handler {
	return func(ctx context.Context, user, actor string, args object) (Reply, error) {
		p, err := e.prepare(ctx, user, args)
		if err != nil {
			return Reply{}, err
		}
		if err = p.lifecycleOps(name, args); err != nil {
			return Reply{}, err
		}
		if err := p.checkAccess(); err != nil {
			return Reply{}, err
		}
		batch, err := e.service.MutateAs(ctx, user, actor, p.requestID, p.ops)
		if err != nil {
			return Reply{}, mapWorkspaceError(p.board, err)
		}
		data := object{"action": name, "operations": len(p.ops)}
		if name == "done" || name == "drop" {
			data["unlocked"], err = unlocked(p.board, withEffects(p.board, batch.Effects), time.Now())
			if err != nil {
				return Reply{}, err
			}
		}
		reply, err := result(data)
		reply.Seq = &batch.Seq
		return reply, err
	}
}
