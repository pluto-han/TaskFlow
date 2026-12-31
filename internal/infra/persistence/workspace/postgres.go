package infraworkspace

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"maps"
	"slices"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
	g "github.com/pluto-han/taskflow/internal/domain/graph"
	w "github.com/pluto-han/taskflow/internal/domain/workspace"
	notifications "github.com/pluto-han/taskflow/internal/infra/persistence/notification"
)

type workspacePrefs struct {
	WeekStart          string `json:"week_start"`
	TimeFormat         string `json:"time_format"`
	WorkStartMin       int    `json:"work_start_min"`
	WorkEndMin         int    `json:"work_end_min"`
	SnapMinutes        int    `json:"snap_minutes"`
	DefaultDurationMin int    `json:"default_duration_min"`
	ListDensity        string `json:"list_density"`
	RightPanelDefault  string `json:"right_panel_default"`
}

type Repository struct {
	pool *pgxpool.Pool
	wake func(string, int64)
}

func New(pool *pgxpool.Pool) *Repository { return &Repository{pool: pool} }

var readOptions = pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly}

func load(ctx context.Context, tx pgx.Tx, user, orderUser string) (g.Board, error) {
	b := g.Board{Folders: map[string]g.Folder{}, Tasks: map[string]g.Task{}, NextOrder: map[string]string{}}
	rows, err := tx.Query(ctx, `SELECT id::text,coalesce(parent_id::text,''),name,color,icon,description,sort_mode,sort_key,archived,hidden_from_next,pinned,version FROM folders WHERE owner_id=$1`, user)
	if err != nil {
		return b, err
	}
	folders, err := pgx.CollectRows(rows, pgx.RowToStructByPos[g.Folder])
	if err != nil {
		return b, err
	}
	for _, f := range folders {
		b.Folders[f.ID] = f
	}
	rows, err = tx.Query(ctx, `SELECT id::text,coalesce(folder_id::text,''),title,description,sort_key,status,start_date,due_from,due,paused,archived,number,created_at,completed_at,version,priority,
 estimate_min,scheduled_date,scheduled_start_min,scheduled_duration_min,block_note,blocked_at,reminder FROM workspace_tasks WHERE owner_id=$1`, user)
	if err != nil {
		return b, err
	}
	tasks, err := pgx.CollectRows(rows, pgx.RowToStructByPos[g.Task])
	if err != nil {
		return b, err
	}
	for _, t := range tasks {
		b.Tasks[t.ID] = t
	}
	rows, err = tx.Query(ctx, `SELECT before_id::text,after_id::text FROM task_dependencies WHERE owner_id=$1 ORDER BY before_id,after_id`, user)
	if err != nil {
		return b, err
	}
	b.Edges, err = pgx.CollectRows(rows, pgx.RowToStructByPos[g.Edge])
	if err != nil {
		return b, err
	}
	rows, err = tx.Query(ctx, `SELECT task_id::text,sort_key FROM next_order WHERE user_id=$1 AND task_id IN (SELECT id FROM workspace_tasks WHERE owner_id=$2)`, orderUser, user)
	if err != nil {
		return b, err
	}
	var id, key string
	_, err = pgx.ForEachRow(rows, []any{&id, &key}, func() error { b.NextOrder[id] = key; return nil })
	if err != nil {
		return b, err
	}
	prefs := g.DefaultWorkspacePrefs()
	b.Prefs = &prefs
	var raw []byte
	err = tx.QueryRow(ctx, `SELECT timezone,prefs,prefs_version FROM user_prefs WHERE user_id=$1`, user).Scan(&b.Timezone, &raw, &b.PrefsVersion)
	if errors.Is(err, pgx.ErrNoRows) {
		b.Timezone = "UTC"
		return b, nil
	}
	if err == nil {
		err = json.Unmarshal(raw, (*workspacePrefs)(b.Prefs))
	}
	return b, err
}

func (r *Repository) LoadSnapshot(ctx context.Context, user string) (w.Snapshot, error) {
	var s w.Snapshot
	tx, err := r.pool.BeginTx(ctx, readOptions)
	if err != nil {
		return s, err
	}
	defer tx.Rollback(ctx)
	if err = tx.QueryRow(ctx, "SELECT seq FROM workspace_sync_clock WHERE id=1").Scan(&s.Seq); err != nil {
		return s, err
	}
	s.Board, err = ownerBoard(ctx, tx, user, user)
	if err != nil {
		return s, err
	}
	rows, err := tx.Query(ctx, `SELECT DISTINCT f.owner_id::text FROM folders f JOIN folder_members m ON f.id=m.folder_id WHERE m.user_id=$1 ORDER BY 1`, user)
	if err != nil {
		return s, err
	}
	owners, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		return s, err
	}
	for _, owner := range owners {
		b, err := ownerBoard(ctx, tx, owner, user)
		if err != nil {
			return s, err
		}
		mergeBoard(&s.Board, visible(b, owner, user, user))
	}
	return s, tx.Commit(ctx)
}

func scanBatch(row pgx.CollectableRow) (w.Batch, error) {
	var b w.Batch
	err := row.Scan(&b.ID, &b.Seq, &b.UndoOfSeq, &b.CreatedAt, &b.Effects, &b.Actor)
	return b, err
}

func (r *Repository) LoadChanges(ctx context.Context, user string, since int64, limit int) (int64, []w.Batch, bool, error) {
	tx, err := r.pool.BeginTx(ctx, readOptions)
	if err != nil {
		return 0, nil, false, err
	}
	defer tx.Rollback(ctx)
	var latest, pruned int64
	err = tx.QueryRow(ctx, `SELECT seq,pruned_seq FROM workspace_sync_clock CROSS JOIN users u WHERE workspace_sync_clock.id=1 AND u.id=$1`, user).Scan(&latest, &pruned)
	if err != nil {
		return 0, nil, false, err
	}
	if since < pruned || since > latest {
		return latest, nil, false, w.ErrResyncRequired
	}
	rows, err := tx.Query(ctx, `SELECT m.id::text,d.seq,coalesce(m.undo_of_seq,0),m.created_at,d.effects,m.actor FROM deliveries d JOIN mutations m USING(seq)
 WHERE d.user_id=$1 AND d.seq>$2 ORDER BY d.seq LIMIT $3`, user, since, limit+1)
	if err != nil {
		return 0, nil, false, err
	}
	batches, err := pgx.CollectRows(rows, scanBatch)
	if err != nil {
		return 0, nil, false, err
	}
	return latest, batches[:min(limit, len(batches))], len(batches) > limit, tx.Commit(ctx)
}

func (r *Repository) History(ctx context.Context, user string, limit int) ([]w.Batch, error) {
	rows, err := r.pool.Query(ctx, `SELECT id::text,seq,coalesce(undo_of_seq,0),created_at,(SELECT d.effects FROM deliveries d WHERE d.user_id=$1 AND d.seq=mutations.seq),actor FROM mutations WHERE owner_id=$1 AND effects IS NOT NULL AND created_at >= $2 ORDER BY seq DESC LIMIT $3`, user, time.Now().Add(-retention).UnixMilli(), limit)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, scanBatch)
}

const retention = 90 * 24 * time.Hour

// Prune under the same owner lock as writes, retaining the durable deduplication key.
func prune(ctx context.Context, tx pgx.Tx, user string, cutoff int64) error {
	_, err := tx.Exec(ctx, `WITH expired AS (
 UPDATE mutations SET ops=NULL,effects=NULL WHERE owner_id=$1 AND ops IS NOT NULL AND created_at<$2 RETURNING seq
 ), removed AS (
 DELETE FROM deliveries WHERE seq IN (SELECT seq FROM expired) RETURNING user_id,seq
 )
 UPDATE users SET pruned_seq=greatest(pruned_seq,r.last_seq) FROM (SELECT user_id,max(seq) last_seq FROM removed GROUP BY user_id) r
 WHERE id=r.user_id`, user, cutoff)
	return err
}

func (r *Repository) Apply(ctx context.Context, user string, req w.Request, hash []byte) (w.Batch, error) {
	b, err := r.apply(ctx, user, req, hash)
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23505" {
		if req.UndoOfSeq != 0 {
			return w.Batch{}, w.ErrUndoConflict
		}
		return w.Batch{}, w.ErrConflict
	}
	return b, err
}

func (r *Repository) apply(ctx context.Context, user string, req w.Request, hash []byte) (w.Batch, error) {
	var b w.Batch
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return b, err
	}
	defer tx.Rollback(ctx)
	// READ COMMITTED gives the statement after the lock a fresh snapshot.
	groups, err := route(ctx, tx, user, req)
	if err != nil {
		return b, err
	}
	now := time.Now()
	if err = prune(ctx, tx, user, now.Add(-retention).UnixMilli()); err != nil {
		return b, err
	}
	var previous, raw []byte
	b.ID = req.ID
	err = tx.QueryRow(ctx, `SELECT seq,coalesce(undo_of_seq,0),created_at,request_hash,(SELECT d.effects FROM deliveries d WHERE d.user_id=$1 AND d.seq=mutations.seq),actor FROM mutations WHERE owner_id=$1 AND id=$2`, user, req.ID).Scan(&b.Seq, &b.UndoOfSeq, &b.CreatedAt, &previous, &raw, &b.Actor)
	if err == nil {
		if !bytes.Equal(previous, hash) {
			return w.Batch{}, w.ErrIdempotencyConflict
		}
		if raw != nil {
			if err = json.Unmarshal(raw, &b.Effects); err != nil {
				return b, err
			}
		}
		return b, tx.Commit(ctx)
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return b, err
	}
	var inverse *w.Effects
	if req.UndoOfSeq != 0 {
		err = tx.QueryRow(ctx, `SELECT effects FROM mutations WHERE owner_id=$1 AND seq=$2 AND effects IS NOT NULL`, user, req.UndoOfSeq).Scan(&inverse)
		if errors.Is(err, pgx.ErrNoRows) {
			return b, w.ErrUndoConflict
		}
		if err != nil {
			return b, err
		}
	}
	b.CreatedAt = now.UnixMilli()
	b.UndoOfSeq = req.UndoOfSeq
	b.Actor = req.Actor
	if len(groups) > 1 {
		b.Effects.Parts = map[string]w.Effects{}
	}
	out := deliveries{user: {}}
	for _, owner := range slices.Sorted(maps.Keys(groups)) {
		ops := groups[owner]
		inv := inverse
		if inverse != nil && inverse.Parts != nil {
			part, ok := inverse.Parts[owner]
			if !ok {
				continue
			}
			inv = &part
		}
		if len(ops) == 0 && inv == nil {
			continue
		}
		board, err := load(ctx, tx, owner, user)
		if err != nil {
			return b, err
		}
		if err = loadCollaboration(ctx, tx, owner, &board); err != nil {
			return b, err
		}
		if err = authorize(board, user, owner, ops); err != nil {
			return b, err
		}
		if inv != nil && owner != user && !allowUndo(board, user, *inv) {
			return b, w.ErrForbidden
		}
		e, err := w.Plan(board, ops, inv, b.CreatedAt, func() (int64, error) {
			var n int64
			err := tx.QueryRow(ctx, `UPDATE users SET next_task_number=next_task_number+1 WHERE id=$1 RETURNING next_task_number-1`, owner).Scan(&n)
			return n, err
		})
		if err != nil {
			return b, err
		}
		for id, t := range e.After.Tasks {
			if old, ok := board.Tasks[id]; ok && board.Shares[old.FolderID].RootID != board.Shares[t.FolderID].RootID && inv == nil {
				e.After.Assignees[id] = nil
			}
		}
		if err = save(ctx, tx, owner, user, w.Batch{Effects: e, CreatedAt: b.CreatedAt}); err != nil {
			return b, err
		}
		if len(board.Shares) == 0 && owner == user {
			delivery := out[user]
			mergeBoard(&delivery.Before, e.Before)
			mergeBoard(&delivery.After, e.After)
			out[user] = delivery
		} else {
			after, err := ownerBoard(ctx, tx, owner, user)
			if err != nil {
				return b, err
			}
			out.collect(owner, user, board, after)
		}
		if b.Effects.Parts != nil {
			b.Effects.Parts[owner] = e
		}
		mergeBoard(&b.Effects.Before, e.Before)
		mergeBoard(&b.Effects.After, e.After)
	}
	effects, err := json.Marshal(b.Effects)
	if err != nil {
		return b, err
	}
	ops, err := json.Marshal(req.Ops)
	if err != nil {
		return b, err
	}
	// Hold the global row lock only through the two log inserts and commit.
	err = tx.QueryRow(ctx, `UPDATE workspace_sync_clock SET seq = seq + 1 WHERE id = 1 RETURNING seq`).Scan(&b.Seq)
	if err != nil {
		return b, err
	}
	_, err = tx.Exec(ctx, `INSERT INTO mutations(seq,id,owner_id,request_hash,undo_of_seq,ops,effects,created_at,actor) VALUES($1,$2,$3,$4,nullif($5::bigint,0),$6,$7,$8,$9)`, b.Seq, b.ID, user, hash, b.UndoOfSeq, ops, effects, b.CreatedAt, b.Actor)
	if err != nil {
		return b, err
	}
	if err = out.insert(ctx, tx, b.Seq); err != nil {
		return b, err
	}
	if err = tx.Commit(ctx); err != nil {
		return b, err
	}
	b.Effects = out[user]
	r.notify(out, b.Seq, user)
	return b, nil
}

func save(ctx context.Context, tx pgx.Tx, user, orderUser string, b w.Batch) error {
	p, a := b.Effects.Before, b.Effects.After
	batch := new(pgx.Batch)
	// Move surviving rows out of deleted subtrees before any cascades run.
	for _, f := range a.Folders {
		batch.Queue(`INSERT INTO folders AS f(owner_id,id,parent_id,name,color,icon,description,sort_mode,sort_key,archived,hidden_from_next,pinned,version)
 VALUES($1,$2,nullif($3,'')::uuid,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
 ON CONFLICT(id) DO UPDATE SET parent_id=excluded.parent_id,name=excluded.name,color=excluded.color,icon=excluded.icon,
 description=excluded.description,sort_mode=excluded.sort_mode,sort_key=excluded.sort_key,archived=excluded.archived,
 hidden_from_next=excluded.hidden_from_next,pinned=excluded.pinned,version=excluded.version WHERE f.owner_id=excluded.owner_id`,
			user, f.ID, f.ParentID, f.Name, f.Color, f.Icon, f.Description, f.SortMode, f.SortKey, f.Archived, f.HiddenFromNext, f.Pinned, f.Version)
	}
	for _, t := range a.Tasks {
		batch.Queue(`INSERT INTO workspace_tasks AS t(owner_id,id,folder_id,title,description,sort_key,status,start_date,due_from,due,paused,archived,number,created_at,completed_at,version,priority,
 estimate_min,scheduled_date,scheduled_start_min,scheduled_duration_min,block_note,blocked_at,reminder)
 VALUES($1,$2,nullif($3,'')::uuid,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24)
 ON CONFLICT(id) DO UPDATE SET folder_id=excluded.folder_id,title=excluded.title,description=excluded.description,
 sort_key=excluded.sort_key,status=excluded.status,start_date=excluded.start_date,due_from=excluded.due_from,due=excluded.due,
 paused=excluded.paused,archived=excluded.archived,number=excluded.number,created_at=excluded.created_at,completed_at=excluded.completed_at,version=excluded.version,priority=excluded.priority,
 estimate_min=excluded.estimate_min,scheduled_date=excluded.scheduled_date,
 scheduled_start_min=excluded.scheduled_start_min,scheduled_duration_min=excluded.scheduled_duration_min,
 block_note=excluded.block_note,blocked_at=excluded.blocked_at,reminder=excluded.reminder
 WHERE t.owner_id=excluded.owner_id`,
			user, t.ID, t.FolderID, t.Title, t.Description, t.SortKey, t.Status, t.StartDate, t.DueFrom, t.Due, t.Paused, t.Archived, t.Number, t.CreatedAt, t.CompletedAt, t.Version, t.Priority,
			t.EstimateMin, t.ScheduledDate, t.ScheduledStartMin, t.ScheduledDurationMin, t.BlockNote, t.BlockedAt, t.Reminder)
	}
	upserts := batch.Len()
	for id, ids := range a.Assignees {
		if slices.Equal(ids, p.Assignees[id]) {
			continue
		}
		batch.Queue("DELETE FROM task_assignees WHERE task_id=$1", id)
		for _, uid := range ids {
			batch.Queue("INSERT INTO task_assignees(task_id,user_id,assigned_at) VALUES($1,$2,$3)", id, uid, b.CreatedAt)
		}
	}
	for _, e := range p.Edges {
		batch.Queue("DELETE FROM task_dependencies WHERE owner_id=$1 AND before_id=$2 AND after_id=$3", user, e.BeforeID, e.AfterID)
	}
	for _, e := range a.Edges {
		batch.Queue("INSERT INTO task_dependencies(owner_id,before_id,after_id) VALUES($1,$2,$3)", user, e.BeforeID, e.AfterID)
	}
	for id := range p.NextOrder {
		batch.Queue("DELETE FROM next_order WHERE user_id=$1 AND task_id=$2", orderUser, id)
	}
	for id, key := range a.NextOrder {
		batch.Queue("INSERT INTO next_order(user_id,task_id,sort_key) VALUES($1,$2,$3)", orderUser, id, key)
	}
	for id := range p.Tasks {
		if _, ok := a.Tasks[id]; !ok {
			batch.Queue("DELETE FROM workspace_tasks WHERE owner_id=$1 AND id=$2", user, id)
		}
	}
	for id := range p.Folders {
		if _, ok := a.Folders[id]; !ok {
			batch.Queue("DELETE FROM folders WHERE owner_id=$1 AND id=$2", user, id)
		}
	}
	if a.Prefs != nil {
		batch.Queue(`INSERT INTO user_prefs(user_id,prefs,prefs_version,updated_at) VALUES($1,$2,$3,$4)
 ON CONFLICT(user_id) DO UPDATE SET prefs=user_prefs.prefs||excluded.prefs,prefs_version=excluded.prefs_version,updated_at=excluded.updated_at`, user, workspacePrefs(*a.Prefs), a.PrefsVersion, b.CreatedAt)
	}
	if a.Timezone != "" {
		batch.Queue(`INSERT INTO user_prefs(user_id,timezone,updated_at) VALUES($1,$2,$3)
 ON CONFLICT(user_id) DO UPDATE SET timezone=excluded.timezone,updated_at=excluded.updated_at`, user, a.Timezone, b.CreatedAt)
	}
	batch.Queue("SET CONSTRAINTS ALL IMMEDIATE")
	results := tx.SendBatch(ctx, batch)
	defer results.Close()
	for range upserts {
		tag, err := results.Exec()
		if err != nil {
			return err
		}
		if tag.RowsAffected() != 1 {
			return w.ErrConflict
		}
	}
	if err := results.Close(); err != nil {
		return err
	}
	return notifications.SyncReminders(ctx, tx, user, p, a, a.Timezone != "")
}
