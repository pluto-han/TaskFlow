package infraworkspace

import (
	"context"
	"errors"
	"github.com/jackc/pgx/v5"
	w "github.com/pluto-han/taskflow/internal/domain/workspace"
	"time"
)

func lockOwner(ctx context.Context, tx pgx.Tx, user string) error {
	_, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(18001,hashtext($1::uuid::text))`, user)
	return err
}
func (r *Repository) ReplaceInvitation(ctx context.Context, user, folder string, i *w.Invitation, hash []byte) error {
	return pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		if err := lockOwner(ctx, tx, user); err != nil {
			return err
		}
		if err := CheckShareRoot(ctx, tx, user, folder); err != nil {
			return err
		}
		now := time.Now().UnixMilli()
		_, err := tx.Exec(ctx, `UPDATE folder_invitations SET revoked_at=$2 WHERE folder_id=$1 AND revoked_at IS NULL`, folder, now)
		if err != nil || i == nil {
			return err
		}
		_, err = tx.Exec(ctx, `INSERT INTO folder_invitations(id,folder_id,inviter_id,token_hash,role,max_uses,expires_at,created_at)
 VALUES(gen_random_uuid(),$1,$2,$3,$4,$5,$6,$7)`, folder, user, hash, i.Role, i.MaxUses, i.ExpiresAt, now)
		return err
	})
}
func (r *Repository) PreviewInvitation(ctx context.Context, hash []byte) (w.Preview, error) {
	var p w.Preview
	var i w.Invitation
	err := r.pool.QueryRow(ctx, `WITH RECURSIVE tree(id) AS (
 SELECT folder_id FROM folder_invitations WHERE token_hash=$1 UNION ALL SELECT f.id FROM folders f JOIN tree t ON t.id=f.parent_id)
 SELECT f.name,u.handle,i.role,i.expires_at,i.revoked_at,i.max_uses,i.use_count,
 (SELECT count(*)+1 FROM folder_members WHERE folder_id=f.id),
 (SELECT count(*) FROM workspace_tasks WHERE folder_id IN (SELECT id FROM tree))
 FROM folder_invitations i JOIN folders f ON f.id=i.folder_id JOIN users u ON u.id=f.owner_id WHERE token_hash=$1`, hash).Scan(&p.FolderName, &p.OwnerHandle, &p.Role, &i.ExpiresAt, &i.RevokedAt, &i.MaxUses, &i.UseCount, &p.MemberCount, &p.TaskCount)
	if errors.Is(err, pgx.ErrNoRows) {
		return p, w.ErrInvitation
	}
	if err != nil {
		return p, err
	}
	p.Status = i.Status(time.Now().UnixMilli())
	if p.Status != "valid" {
		return w.Preview{Status: p.Status}, nil
	}
	p.OwnerName = p.OwnerHandle
	return p, nil
}
func (r *Repository) AcceptInvitation(ctx context.Context, user string, hash []byte) (string, error) {
	var folder string
	err := pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		var owner string
		err := tx.QueryRow(ctx, "SELECT inviter_id::text FROM folder_invitations WHERE token_hash=$1", hash).Scan(&owner)
		if errors.Is(err, pgx.ErrNoRows) {
			return w.ErrInvitation
		}
		if err != nil {
			return err
		}
		if err = lockOwner(ctx, tx, owner); err != nil {
			return err
		}
		var i w.Invitation
		err = tx.QueryRow(ctx, `SELECT folder_id::text,role,expires_at,revoked_at,max_uses,use_count FROM folder_invitations WHERE token_hash=$1 FOR UPDATE`, hash).Scan(&folder, &i.Role, &i.ExpiresAt, &i.RevokedAt, &i.MaxUses, &i.UseCount)
		if errors.Is(err, pgx.ErrNoRows) {
			return w.ErrInvitation
		}
		if err != nil {
			return err
		}
		now := time.Now().UnixMilli()
		if i.Status(now) != "valid" {
			return w.ErrInvitation
		}
		if owner == user {
			return w.ErrInvalid
		}
		tag, err := tx.Exec(ctx, `INSERT INTO folder_members(folder_id,user_id,role,added_by,joined_at) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`, folder, user, i.Role, owner, now)
		if err != nil || tag.RowsAffected() == 0 {
			return err
		}
		_, err = tx.Exec(ctx, "UPDATE folder_invitations SET use_count=use_count+1 WHERE token_hash=$1", hash)
		return err
	})
	return folder, err
}
