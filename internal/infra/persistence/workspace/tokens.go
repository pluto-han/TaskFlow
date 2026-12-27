package infraworkspace

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"
	w "github.com/pluto-han/taskflow/internal/domain/workspace"
)

func (r *Repository) CreateToken(ctx context.Context, t w.Token, hash []byte) error {
	_, err := r.pool.Exec(ctx, `INSERT INTO api_tokens(id,user_id,name,scope,secret_hash,created_at,expires_at) VALUES($1,$2,$3,$4,$5,$6,$7)`, t.ID, t.UserID, t.Name, t.Scope, hash, t.CreatedAt, t.ExpiresAt)
	return err
}

func (r *Repository) AuthenticateToken(ctx context.Context, hash []byte, now int64) (w.Token, error) {
	var t w.Token
	err := r.pool.QueryRow(ctx, `UPDATE api_tokens SET last_used_at=$2 WHERE secret_hash=$1 AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at>$2) RETURNING id::text,user_id::text,name,scope,created_at,last_used_at,revoked_at,expires_at`, hash, now).
		Scan(&t.ID, &t.UserID, &t.Name, &t.Scope, &t.CreatedAt, &t.LastUsedAt, &t.RevokedAt, &t.ExpiresAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return t, w.ErrUnauthorized
	}
	return t, err
}

func (r *Repository) ListTokens(ctx context.Context, user string) ([]w.Token, error) {
	rows, err := r.pool.Query(ctx, `SELECT id::text,user_id::text,name,scope,created_at,last_used_at,revoked_at,expires_at FROM api_tokens WHERE user_id=$1 ORDER BY created_at DESC,id`, user)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[w.Token])
}

func (r *Repository) RevokeToken(ctx context.Context, user, id string, now int64) error {
	_, err := r.pool.Exec(ctx, `UPDATE api_tokens SET revoked_at=$3 WHERE user_id=$1 AND id=$2 AND revoked_at IS NULL`, user, id, now)
	return err
}
