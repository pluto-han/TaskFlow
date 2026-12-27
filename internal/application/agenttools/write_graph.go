package applicationagenttools

import (
	"context"
	"encoding/json"

	g "github.com/pluto-han/taskflow/internal/domain/graph"
	w "github.com/pluto-han/taskflow/internal/domain/workspace"
)

func dependencies(add bool) func(*writePlan, object) (object, error) {
	return func(p *writePlan, args object) (object, error) {
		before, hasBefore := args["before"]
		after, hasAfter := args["after"]
		refs := []any{before, after}
		if raw, chain := args["tasks"]; chain {
			list, ok := raw.([]any)
			if !add || hasBefore || hasAfter || !ok || len(list) < 2 {
				return nil, invalid("provide a pair or a chain of at least two tasks")
			}
			refs = list
		} else if !hasBefore || !hasAfter {
			return nil, invalid("before and after are required")
		}
		kind := "remove_dependency"
		if add {
			kind = "add_dependency"
		}
		var previous string
		for _, ref := range refs {
			id, err := ResolveTaskRef(p.board, ref)
			if err != nil {
				return nil, err
			}
			if previous != "" {
				p.ops = append(p.ops, w.Operation{Type: kind, Edge: g.Edge{BeforeID: previous, AfterID: id}})
			}
			previous = id
		}
		return object{"action": kind, "tasks": refs}, nil
	}
}

func (e *Executor) undo(ctx context.Context, user, actor string, args object) (Reply, error) {
	seqArg, _ := args["seq"].(json.Number)
	seq, err := seqArg.Int64()
	if err != nil || seq < 1 {
		return Reply{}, invalid("seq must be a positive integer")
	}
	id, err := requestID(args)
	if err != nil {
		return Reply{}, err
	}
	batch, err := e.service.UndoAs(ctx, user, actor, id, seq)
	if err != nil {
		return Reply{}, mapWorkspaceError(g.Board{}, err)
	}
	reply, err := result(object{"undo_of_seq": seq})
	reply.Seq = &batch.Seq
	return reply, err
}
