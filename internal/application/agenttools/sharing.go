package applicationagenttools

import (
	"fmt"
	g "github.com/pluto-han/taskflow/internal/domain/graph"
	w "github.com/pluto-han/taskflow/internal/domain/workspace"
	"slices"
)

func taskLabel(b g.Board, id string) string {
	t := b.Tasks[id]
	label := fmt.Sprintf("#%d", t.Number)
	if owner := referenceOwner(b, t.FolderID); owner != "" {
		return "@" + owner + label
	}
	return label
}
func assignedHandles(b g.Board, id string) []string {
	handles := []string{}
	for _, m := range b.Shares[b.Tasks[id].FolderID].Members {
		if slices.Contains(b.Assignees[id], m.UserID) {
			handles = append(handles, "@"+m.Handle)
		}
	}
	return handles
}

// Dry runs never reach persistence. Check both endpoints against the same
// visible snapshot used to resolve references, including newly planned tasks.
func (p *writePlan) checkAccess() error {
	tasks := map[string]string{}
	for id, t := range p.board.Tasks {
		tasks[id] = t.FolderID
	}
	for _, op := range p.ops {
		if op.Type == "create_task" {
			tasks[op.Task.ID] = op.Task.FolderID
		}
		for _, folder := range []string{op.Folder.ID, op.Folder.ParentID, op.Task.FolderID, tasks[op.Task.ID], tasks[op.Edge.BeforeID], tasks[op.Edge.AfterID]} {
			if p.board.Shares[folder].Role == "viewer" {
				return mapWorkspaceError(p.board, w.ErrForbidden)
			}
		}
		if op.Edge.BeforeID != "" && referenceOwner(p.board, tasks[op.Edge.BeforeID]) != referenceOwner(p.board, tasks[op.Edge.AfterID]) {
			return invalid("dependency crosses owners")
		}
	}
	return nil
}
