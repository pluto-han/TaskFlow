package infraworkspace

import (
	"context"
	"github.com/jackc/pgx/v5"
	g "github.com/pluto-han/taskflow/internal/domain/graph"
	w "github.com/pluto-han/taskflow/internal/domain/workspace"
	"maps"
	"slices"
)

// Discover owners before locking. Authorization uses fresh rows after all locks.
func route(ctx context.Context, tx pgx.Tx, actor string, req w.Request) (map[string][]w.Operation, error) {
	groups := map[string][]w.Operation{actor: nil}
	var ids []string
	for _, op := range req.Ops {
		for _, id := range []string{op.Task.ID, op.Task.FolderID, op.Folder.ID, op.Folder.ParentID, op.Edge.BeforeID, op.Edge.AfterID} {
			if w.ValidID(id) {
				ids = append(ids, id)
			}
		}
	}
	rows, err := tx.Query(ctx, `SELECT id::text,owner_id::text,true FROM folders WHERE id=ANY($1::uuid[])
 UNION ALL SELECT id::text,owner_id::text,false FROM workspace_tasks WHERE id=ANY($1::uuid[])`, ids)
	if err != nil {
		return nil, err
	}
	folders, tasks := map[string]string{}, map[string]string{}
	var id, owner string
	var folder bool
	_, err = pgx.ForEachRow(rows, []any{&id, &owner, &folder}, func() error {
		if folder {
			folders[id] = owner
		} else {
			tasks[id] = owner
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	for _, op := range req.Ops {
		owner = actor
		switch op.Type {
		case "create_folder":
			if op.Folder.ParentID != "" {
				owner = folders[op.Folder.ParentID]
			}
			folders[op.Folder.ID] = owner
		case "update_folder", "delete_folder":
			owner = folders[op.Folder.ID]
		case "create_task":
			if op.Task.FolderID != "" {
				owner = folders[op.Task.FolderID]
			}
			tasks[op.Task.ID] = owner
		case "update_task", "delete_task", "set_task_assignees", "set_next_order":
			owner = tasks[op.Task.ID]
		case "add_dependency", "remove_dependency":
			owner = tasks[op.Edge.BeforeID]
			if owner != tasks[op.Edge.AfterID] {
				return nil, w.ErrInvalid
			}
		}
		if owner == "" {
			owner = actor
		}
		groups[owner] = append(groups[owner], op)
	}
	if req.UndoOfSeq != 0 {
		var owners []string
		err = tx.QueryRow(ctx, `SELECT ARRAY(SELECT jsonb_object_keys(nullif(effects->'Parts','null'::jsonb))) FROM mutations WHERE owner_id=$1 AND seq=$2`, actor, req.UndoOfSeq).Scan(&owners)
		if err != nil {
			return nil, w.ErrUndoConflict
		}
		for _, o := range owners {
			groups[o] = nil
		}
	}
	for _, o := range slices.Sorted(maps.Keys(groups)) {
		if err = lockOwner(ctx, tx, o); err != nil {
			return nil, err
		}
	}
	return groups, nil
}

func loadCollaboration(ctx context.Context, tx pgx.Tx, owner string, b *g.Board) error {
	rows, err := tx.Query(ctx, `SELECT f.id::text FROM folders f JOIN (`+sharedRoots+`) r ON r.folder_id=f.id WHERE f.owner_id=$1`, owner)
	if err != nil {
		return err
	}
	roots, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		return err
	}
	b.Shares = map[string]g.Share{}
	for _, root := range roots {
		ms, err := members(ctx, tx, root)
		if err != nil {
			return err
		}
		share := g.Share{OwnerID: owner, OwnerHandle: ms[0].Handle, Role: "owner", RootID: root}
		for _, m := range ms {
			share.Members = append(share.Members, g.Participant{UserID: m.UserID, Handle: m.Handle, Role: string(m.Role), AssignedCount: m.AssignedCount})
		}
		b.Shares[root] = share
	}
	for id := range b.Folders {
		if sh := folderShare(*b, id); sh.RootID != "" {
			b.Shares[id] = sh
		}
	}
	b.Assignees = map[string][]string{}
	rows, err = tx.Query(ctx, `SELECT a.task_id::text,array_agg(a.user_id::text ORDER BY a.user_id) FROM task_assignees a JOIN workspace_tasks t ON t.id=a.task_id WHERE t.owner_id=$1 GROUP BY a.task_id`, owner)
	if err != nil {
		return err
	}
	var id string
	var ids []string
	_, err = pgx.ForEachRow(rows, []any{&id, &ids}, func() error { b.Assignees[id] = ids; return nil })
	return err
}
func folderShare(b g.Board, id string) g.Share {
	for ; id != ""; id = b.Folders[id].ParentID {
		if s := b.Shares[id]; s.RootID != "" {
			return s
		}
	}
	return g.Share{}
}
func roleFor(s g.Share, user string) w.Role {
	for _, m := range s.Members {
		if m.UserID == user {
			return w.Role(m.Role)
		}
	}
	return ""
}

func authorize(b g.Board, actor, owner string, ops []w.Operation) error {
	shares := maps.Clone(b.Shares)
	tasks := map[string]string{}
	for id, t := range b.Tasks {
		tasks[id] = t.FolderID
	}
	for i, op := range ops {
		f, t := op.Folder, op.Task
		src, dst := shares[tasks[t.ID]], shares[t.FolderID]
		switch op.Type {
		case "create_folder":
			src = shares[f.ParentID]
			shares[f.ID] = src
		case "update_folder", "delete_folder":
			src = shares[f.ID]
			if actor != owner && !roleFor(src, actor).CanWrite() {
				return w.ErrForbidden
			}
			if src.RootID == f.ID && src.RootID != "" {
				if actor != owner {
					if op.Type == "delete_folder" || f.ParentID != "" {
						return w.ErrForbidden
					}
					// A shared root's private parent is omitted from the member's snapshot.
					ops[i].Folder.ParentID = b.Folders[f.ID].ParentID
				} else if op.Type == "update_folder" && shares[f.ParentID].RootID != "" {
					return w.ErrInvalid
				}
			} else if op.Type == "update_folder" && src.RootID != shares[f.ParentID].RootID {
				return w.ErrInvalid
			}
		case "create_task":
			src = dst
			tasks[t.ID] = t.FolderID
		case "update_task":
			if actor != owner && src.RootID != dst.RootID {
				return w.ErrForbidden
			}
			tasks[t.ID] = t.FolderID
		case "set_task_assignees":
			if actor != owner && !roleFor(src, actor).CanWrite() {
				return w.ErrForbidden
			}
			var ms []w.Member
			for _, m := range src.Members {
				ms = append(ms, w.Member{UserID: m.UserID})
			}
			if src.RootID == "" || !(w.Assignment{TaskID: t.ID, AssigneeIDs: op.AssigneeIDs}).Valid(ms) {
				return w.ErrInvalid
			}
		case "add_dependency", "remove_dependency":
			src = shares[tasks[op.Edge.BeforeID]]
			if actor != owner && (!roleFor(src, actor).CanWrite() || !roleFor(shares[tasks[op.Edge.AfterID]], actor).CanWrite()) {
				if roleFor(src, actor) == w.Viewer || roleFor(shares[tasks[op.Edge.AfterID]], actor) == w.Viewer {
					return w.ErrForbidden
				}
				return w.ErrInvalid
			}
		case "set_next_order":
			if actor != owner && roleFor(src, actor) == "" {
				return w.ErrForbidden
			}
			continue
		}
		if actor != owner && !roleFor(src, actor).CanWrite() {
			return w.ErrForbidden
		}
	}
	return nil
}

func mergeBoard(dst *g.Board, src g.Board) {
	if dst.Tasks == nil {
		dst.Tasks = map[string]g.Task{}
		dst.Folders = map[string]g.Folder{}
		dst.NextOrder = map[string]string{}
		dst.Assignees = map[string][]string{}
		dst.Shares = map[string]g.Share{}
	}
	maps.Copy(dst.Tasks, src.Tasks)
	maps.Copy(dst.Folders, src.Folders)
	maps.Copy(dst.NextOrder, src.NextOrder)
	maps.Copy(dst.Assignees, src.Assignees)
	maps.Copy(dst.Shares, src.Shares)
	dst.Edges = append(dst.Edges, src.Edges...)
	if src.Timezone != "" {
		dst.Timezone = src.Timezone
	}
	if src.Prefs != nil {
		dst.Prefs, dst.PrefsVersion = src.Prefs, src.PrefsVersion
	}
}

// A task moved out of a subtree loses its old assignments. Revalidate restored
// assignments too, since an assignee can leave while a task is deleted.
func checkAssignments(b g.Board, e w.Effects, ops []w.Operation, undo bool) error {
	b.Folders = maps.Clone(b.Folders)
	maps.Copy(b.Folders, e.After.Folders)
	explicit := map[string]bool{}
	for _, op := range ops {
		switch op.Type {
		case "set_task_assignees":
			explicit[op.Task.ID] = true
		case "update_task":
			if b.Shares[b.Tasks[op.Task.ID].FolderID].RootID != folderShare(b, op.Task.FolderID).RootID {
				explicit[op.Task.ID] = false
			}
		}
	}
	for id, ids := range e.After.Assignees {
		sh := folderShare(b, e.After.Tasks[id].FolderID)
		if old, ok := b.Tasks[id]; ok && !undo && !explicit[id] && b.Shares[old.FolderID].RootID != sh.RootID {
			e.After.Assignees[id] = nil
			continue
		}
		for _, uid := range ids {
			if roleFor(sh, uid) == "" {
				if undo {
					return w.ErrUndoConflict
				}
				return w.ErrInvalid
			}
		}
	}
	return nil
}
