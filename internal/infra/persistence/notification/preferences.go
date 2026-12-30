package infranotification

import (
	"context"
	"errors"
	"github.com/jackc/pgx/v5"
	domain "github.com/pluto-han/taskflow/internal/application/notification"
	g "github.com/pluto-han/taskflow/internal/domain/graph"
)

func (s *Repository) Preferences(ctx context.Context, owner string) (domain.Preferences, error) {
	p := domain.Preferences{Notifications: domain.Defaults()}
	var rules *domain.Rules
	err := s.pool.QueryRow(ctx, `SELECT prefs_version,prefs->'notifications' FROM user_prefs WHERE user_id=$1`, owner).Scan(&p.Version, &rules)
	if rules != nil {
		p.Notifications = *rules
	}
	if errors.Is(err, pgx.ErrNoRows) {
		err = nil
	}
	return p, err
}
func (s *Repository) SavePreferences(ctx context.Context, owner string, p domain.Preferences) (domain.Preferences, error) {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return p, err
	}
	defer rollback(tx)
	// Serialize with the workspace mutation path, including the first preferences write.
	if _, err = tx.Exec(ctx, `SELECT pg_advisory_xact_lock(18001,hashtext($1::uuid::text))`, owner); err != nil {
		return p, err
	}
	err = tx.QueryRow(ctx, `INSERT INTO user_prefs AS u(user_id,prefs,prefs_version,updated_at)
 SELECT $1,jsonb_build_object('notifications',$2::jsonb),1,(extract(epoch from now())*1000)::bigint
 WHERE $3::bigint=0 OR EXISTS(SELECT FROM user_prefs WHERE user_id=$1)
 ON CONFLICT(user_id) DO UPDATE SET prefs=u.prefs||excluded.prefs,prefs_version=u.prefs_version+1,updated_at=excluded.updated_at
 WHERE u.prefs_version=$3 RETURNING prefs_version`, owner, p.Notifications, p.Version).Scan(&p.Version)
	if errors.Is(err, pgx.ErrNoRows) {
		return p, domain.ErrConflict
	}
	if err != nil {
		return p, err
	}
	if err = SyncReminders(ctx, tx, owner, g.Board{}, g.Board{}, true); err != nil {
		return p, err
	}
	return p, tx.Commit(ctx)
}
