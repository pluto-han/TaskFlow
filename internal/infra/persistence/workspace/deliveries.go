package infraworkspace

import (
	"context"
	"maps"
	"reflect"
	"slices"
	"time"

	"github.com/jackc/pgx/v5"
	g "github.com/pluto-han/taskflow/internal/domain/graph"
	w "github.com/pluto-han/taskflow/internal/domain/workspace"
)

func ownerBoard(ctx context.Context, tx pgx.Tx, owner, actor string) (g.Board, error) {
	b, err := load(ctx, tx, owner, actor)
	if err == nil {
		err = loadCollaboration(ctx, tx, owner, &b)
	}
	return b, err
}

// Project each side independently. Moving a row across a visibility boundary
// becomes a creation or deletion without exposing its inaccessible contents.
func visible(b g.Board, owner, actor, user string) g.Board {
	var v g.Board
	mergeBoard(&v, g.Board{})
	if user == owner {
		v.Timezone, v.Prefs, v.PrefsVersion = b.Timezone, b.Prefs, b.PrefsVersion
	}
	for id, f := range b.Folders {
		sh := b.Shares[id]
		if user != owner {
			role := roleFor(sh, user)
			if role == "" {
				continue
			}
			sh.Role = string(role)
			if id == sh.RootID {
				f.ParentID = ""
			}
		}
		v.Folders[id] = f
		if sh.RootID != "" {
			v.Shares[id] = sh
		}
	}
	for id, t := range b.Tasks {
		if _, ok := v.Folders[t.FolderID]; !ok && user != owner {
			continue
		}
		v.Tasks[id] = t
		v.Assignees[id] = b.Assignees[id]
		if key, ok := b.NextOrder[id]; ok && user == actor {
			v.NextOrder[id] = key
		}
	}
	for _, e := range b.Edges {
		if v.Tasks[e.BeforeID].ID != "" && v.Tasks[e.AfterID].ID != "" {
			v.Edges = append(v.Edges, e)
		}
	}
	return v
}

func delta(a, b g.Board) g.Board {
	d := w.Difference(a, b)
	d.Shares = map[string]g.Share{}
	for id, f := range a.Folders {
		if !reflect.DeepEqual(a.Shares[id], b.Shares[id]) {
			d.Folders[id] = f
		}
		if _, ok := d.Folders[id]; ok && a.Shares[id].RootID != "" {
			d.Shares[id] = a.Shares[id]
		}
	}
	for id, t := range a.Tasks {
		if !slices.Equal(a.Assignees[id], b.Assignees[id]) || a.Shares[t.FolderID].Role != b.Shares[t.FolderID].Role {
			d.Tasks[id] = t
			d.Assignees[id] = a.Assignees[id]
		}
		if _, ok := d.Tasks[id]; ok && a.Shares[t.FolderID].RootID != "" {
			d.Shares[t.FolderID] = a.Shares[t.FolderID]
		}
	}
	return d
}
func empty(b g.Board) bool {
	return len(b.Tasks)+len(b.Folders)+len(b.Edges)+len(b.NextOrder) == 0 && b.Prefs == nil && b.Timezone == ""
}

type deliveries map[string]w.Effects

func (d deliveries) collect(owner, actor string, before, after g.Board) {
	users := map[string]bool{owner: true}
	for _, b := range []g.Board{before, after} {
		for id, sh := range b.Shares {
			if id == sh.RootID {
				for _, m := range sh.Members {
					users[m.UserID] = true
				}
			}
		}
	}
	for u := range users {
		p, a := visible(before, owner, actor, u), visible(after, owner, actor, u)
		left, right := delta(p, a), delta(a, p)
		if empty(left) && empty(right) {
			continue
		}
		e := d[u]
		mergeBoard(&e.Before, left)
		mergeBoard(&e.After, right)
		if u != owner {
			for root, sh := range p.Shares {
				if root != sh.RootID || a.Shares[root].RootID != "" {
					continue
				}
				ev := w.ShareEvent{Type: "access_revoked", FolderID: root, FolderIDs: []string{}, TaskIDs: []string{}}
				for id, s := range p.Shares {
					if s.RootID == root {
						ev.FolderIDs = append(ev.FolderIDs, id)
						delete(e.Before.Folders, id)
						delete(e.Before.Shares, id)
					}
				}
				for id, t := range p.Tasks {
					if p.Shares[t.FolderID].RootID == root {
						ev.TaskIDs = append(ev.TaskIDs, id)
						delete(e.Before.Tasks, id)
						delete(e.Before.Assignees, id)
					}
				}
				slices.Sort(ev.FolderIDs)
				slices.Sort(ev.TaskIDs)
				e.Events = append(e.Events, ev)
			}
		}
		d[u] = e
	}
}
func (d deliveries) insert(ctx context.Context, tx pgx.Tx, seq int64) error {
	for user, e := range d {
		for _, ev := range e.Events {
			if ev.Type == "access_revoked" {
				if err := redact(ctx, tx, user, ev.FolderID); err != nil {
					return err
				}
			}
		}
		if _, err := tx.Exec(ctx, "INSERT INTO deliveries(user_id,seq,effects) VALUES($1,$2,$3)", user, seq, e); err != nil {
			return err
		}
	}
	return nil
}

type membershipChange struct {
	seq        int64
	recipients deliveries
}

func (c *membershipChange) record(ctx context.Context, tx pgx.Tx, owner, folder, target, kind string, before g.Board) error {
	after, err := ownerBoard(ctx, tx, owner, owner)
	if err != nil {
		return err
	}
	c.recipients = deliveries{}
	c.recipients.collect(owner, owner, before, after)
	for u, e := range c.recipients {
		if u == target && kind == "member_removed" {
			e.Before = g.Board{}
		} else {
			e.Events = append(e.Events, w.ShareEvent{Type: kind, FolderID: folder, UserID: target})
		}
		c.recipients[u] = e
	}
	if len(c.recipients) == 0 {
		return nil
	}
	if err = tx.QueryRow(ctx, "UPDATE workspace_sync_clock SET seq=seq+1 WHERE id=1 RETURNING seq").Scan(&c.seq); err != nil {
		return err
	}
	_, err = tx.Exec(ctx, `INSERT INTO mutations(seq,id,owner_id,request_hash,ops,created_at,actor) VALUES($1,gen_random_uuid(),$2,''::bytea,'[]',$3,'sharing')`, c.seq, owner, time.Now().UnixMilli())
	if err != nil {
		return err
	}
	return c.recipients.insert(ctx, tx, c.seq)
}

func (r *Repository) SetWake(wake func(string, int64)) { r.wake = wake }
func (r *Repository) notify(d deliveries, seq int64, except string) {
	if r.wake == nil {
		return
	}
	for u := range d {
		if u != except {
			r.wake(u, seq)
		}
	}
}

func allowUndo(b g.Board, actor string, e w.Effects) bool {
	folders := maps.Clone(b.Folders)
	for id, f := range e.Before.Folders {
		if _, ok := folders[id]; !ok {
			folders[id] = f
		}
	}
	b.Folders = folders
	for _, side := range []g.Board{e.Before, e.After} {
		for id := range side.NextOrder {
			if roleFor(b.Shares[b.Tasks[id].FolderID], actor) == "" {
				return false
			}
		}
		for id := range side.Folders {
			sh := folderShare(b, id)
			if !roleFor(sh, actor).CanWrite() || id == sh.RootID && e.Before.Folders[id].ID == "" {
				return false
			}
		}
		for id, t := range side.Tasks {
			if live, ok := b.Tasks[id]; ok && !roleFor(folderShare(b, live.FolderID), actor).CanWrite() {
				return false
			}
			if !roleFor(folderShare(b, t.FolderID), actor).CanWrite() {
				return false
			}
		}
	}
	return true
}

// Redact historical deliveries too. Keep unrelated rows in mixed batches and
// leave the original mutation intact for version checks and deduplication.
func redact(ctx context.Context, tx pgx.Tx, user, root string) error {
	rows, err := tx.Query(ctx, `SELECT seq,effects FROM deliveries WHERE user_id=$1 AND
 jsonb_path_exists(effects,'$.*.Shares.* ? (@.RootID == $root)',jsonb_build_object('root',$2::text)) FOR UPDATE`, user, root)
	if err != nil {
		return err
	}
	type record struct {
		Seq     int64
		Effects w.Effects
	}
	records, err := pgx.CollectRows(rows, pgx.RowToStructByPos[record])
	if err != nil {
		return err
	}
	for _, r := range records {
		for _, side := range []*g.Board{&r.Effects.Before, &r.Effects.After} {
			removed := map[string]bool{}
			for id, t := range side.Tasks {
				if side.Shares[t.FolderID].RootID == root {
					removed[id] = true
					delete(side.Tasks, id)
					delete(side.Assignees, id)
					delete(side.NextOrder, id)
				}
			}
			side.Edges = slices.DeleteFunc(side.Edges, func(e g.Edge) bool { return removed[e.BeforeID] || removed[e.AfterID] })
			for id, s := range side.Shares {
				if s.RootID == root {
					delete(side.Folders, id)
					delete(side.Shares, id)
				}
			}
		}
		r.Effects.Events = slices.DeleteFunc(r.Effects.Events, func(e w.ShareEvent) bool { return e.FolderID == root && e.Type != "access_revoked" })
		if _, err = tx.Exec(ctx, "UPDATE deliveries SET effects=$3 WHERE user_id=$1 AND seq=$2", user, r.Seq, r.Effects); err != nil {
			return err
		}
	}
	return nil
}
