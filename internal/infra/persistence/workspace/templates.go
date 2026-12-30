package infraworkspace

import (
	"context"

	"github.com/jackc/pgx/v5"
	w "github.com/pluto-han/taskflow/internal/domain/workspace"
)

func (r *Repository) ListTemplates(ctx context.Context, user string) ([]w.Template, error) {
	rows, err := r.pool.Query(ctx, `SELECT id::text,name,icon,color,anchor_mode,tasks_json,edges_json,created_at,updated_at
 FROM workspace_templates WHERE user_id=$1 ORDER BY updated_at DESC,id`, user)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[w.Template])
}

func (r *Repository) SaveTemplate(ctx context.Context, user string, t w.Template) (w.Template, error) {
	err := r.pool.QueryRow(ctx, `INSERT INTO workspace_templates
 (user_id,id,name,icon,color,anchor_mode,tasks_json,edges_json,created_at,updated_at)
 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
 ON CONFLICT (user_id,id) DO UPDATE SET name=excluded.name,icon=excluded.icon,color=excluded.color,
 anchor_mode=excluded.anchor_mode,tasks_json=excluded.tasks_json,edges_json=excluded.edges_json,updated_at=excluded.updated_at
 RETURNING created_at,updated_at`, user, t.ID, t.Name, t.Icon, t.Color, t.AnchorMode, t.Tasks, t.Edges, t.CreatedAt, t.UpdatedAt).Scan(&t.CreatedAt, &t.UpdatedAt)
	return t, err
}

func (r *Repository) DeleteTemplate(ctx context.Context, user, id string) error {
	_, err := r.pool.Exec(ctx, `DELETE FROM workspace_templates WHERE user_id=$1 AND id=$2`, user, id)
	return err
}
