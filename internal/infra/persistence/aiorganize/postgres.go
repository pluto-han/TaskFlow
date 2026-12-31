package infraaiorganize

import (
	"context"
	"errors"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	app "github.com/pluto-han/taskflow/internal/application/aiorganize"
)

type Repository struct{ pool *pgxpool.Pool }

func New(pool *pgxpool.Pool) *Repository { return &Repository{pool} }
func (r *Repository) Get(ctx context.Context, owner string) (*app.Stored, error) {
	var s app.Stored
	err := r.pool.QueryRow(ctx, `SELECT provider,base_url,api_key_ciphertext,api_key_nonce,api_key_hint,
 text_model,vision_model,detect_dependencies,suggest_dates_estimates,context_scope
 FROM user_ai_configs WHERE owner_id=$1`, owner).Scan(&s.Provider, &s.BaseURL, &s.Ciphertext, &s.Nonce, &s.Hint, &s.TextModel, &s.VisionModel, &s.DetectDependencies, &s.SuggestDatesEstimates, &s.ContextScope)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &s, nil
}
func (r *Repository) Upsert(ctx context.Context, owner string, s app.Stored) error {
	_, err := r.pool.Exec(ctx, `INSERT INTO user_ai_configs(owner_id,provider,base_url,api_key_ciphertext,api_key_nonce,api_key_hint,
 text_model,vision_model,detect_dependencies,suggest_dates_estimates,context_scope)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
 ON CONFLICT(owner_id) DO UPDATE SET provider=excluded.provider,base_url=excluded.base_url,
 api_key_ciphertext=excluded.api_key_ciphertext,api_key_nonce=excluded.api_key_nonce,api_key_hint=excluded.api_key_hint,
 text_model=excluded.text_model,vision_model=excluded.vision_model,detect_dependencies=excluded.detect_dependencies,
 suggest_dates_estimates=excluded.suggest_dates_estimates,context_scope=excluded.context_scope,updated_at=now()`,
		owner, s.Provider, s.BaseURL, s.Ciphertext, s.Nonce, s.Hint, s.TextModel, s.VisionModel, s.DetectDependencies, s.SuggestDatesEstimates, s.ContextScope)
	return err
}
func (r *Repository) Delete(ctx context.Context, owner string) error {
	_, err := r.pool.Exec(ctx, "DELETE FROM user_ai_configs WHERE owner_id=$1", owner)
	return err
}
