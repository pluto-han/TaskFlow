package infraworkspace

import (
	"context"
	"errors"
	"github.com/jackc/pgx/v5"
	w "github.com/pluto-han/taskflow/internal/domain/workspace"
	notifications "github.com/pluto-han/taskflow/internal/infra/persistence/notification"
	"slices"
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
	var change membershipChange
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
		before, err := ownerBoard(ctx, tx, owner, owner)
		if err != nil {
			return err
		}
		tag, err := tx.Exec(ctx, `INSERT INTO folder_members(folder_id,user_id,role,added_by,joined_at) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`, folder, user, i.Role, owner, now)
		if err != nil || tag.RowsAffected() == 0 {
			return err
		}
		_, err = tx.Exec(ctx, "UPDATE folder_invitations SET use_count=use_count+1 WHERE token_hash=$1", hash)
		if err != nil {
			return err
		}
		return change.record(ctx, tx, owner, folder, user, "member_joined", before)
	})
	if err == nil {
		r.notify(change.recipients, change.seq, "")
	}
	return folder, err
}

func members(ctx context.Context, tx pgx.Tx, folder string) ([]w.Member, error) {
	rows, err := tx.Query(ctx, subtree+`, people AS (
 SELECT owner_id AS user_id,'owner' AS role FROM folders WHERE id=$1
 UNION ALL SELECT user_id,role FROM folder_members WHERE folder_id=$1)
 SELECT u.id::text,u.handle,p.role,(SELECT count(*) FROM task_assignees a JOIN workspace_tasks t ON t.id=a.task_id WHERE a.user_id=u.id AND t.folder_id IN (SELECT id FROM tree))
 FROM people p JOIN users u ON u.id=p.user_id ORDER BY p.role='owner' DESC,u.handle`, folder)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[w.Member])
}

func (r *Repository) Sharing(ctx context.Context, user, folder string) (w.Sharing, error) {
	var s w.Sharing
	err := pgx.BeginTxFunc(ctx, r.pool, readOptions, func(tx pgx.Tx) error {
		a, err := ResolveFolderAccess(ctx, tx, user, folder)
		if err != nil {
			return err
		}
		if a.ShareRootID != "" {
			folder = a.ShareRootID
		}
		s.FolderID, s.Role = folder, a.Role
		s.Members, err = members(ctx, tx, folder)
		if err != nil || a.Role != w.Owner {
			return err
		}
		var i w.Invitation
		err = tx.QueryRow(ctx, `SELECT role,expires_at,max_uses,use_count FROM folder_invitations WHERE folder_id=$1 AND revoked_at IS NULL`, folder).Scan(&i.Role, &i.ExpiresAt, &i.MaxUses, &i.UseCount)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err == nil && i.Status(time.Now().UnixMilli()) == "valid" {
			s.Invitation = &i
		}
		return err
	})
	return s, err
}

func (r *Repository) ChangeMember(ctx context.Context, user, folder, target string, role w.Role) error {
	var change membershipChange
	err := pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		a, err := ResolveFolderAccess(ctx, tx, user, folder)
		if err != nil {
			return err
		}
		if err = lockOwner(ctx, tx, a.OwnerID); err != nil {
			return err
		}
		a, err = ResolveFolderAccess(ctx, tx, user, folder)
		if err != nil {
			return err
		}
		if a.ShareRootID != folder || target == a.OwnerID || a.Role != w.Owner && (user != target || role != "") {
			return w.ErrForbidden
		}
		before, err := ownerBoard(ctx, tx, a.OwnerID, a.OwnerID)
		if err != nil {
			return err
		}
		if role != "" {
			tag, err := tx.Exec(ctx, "UPDATE folder_members SET role=$3 WHERE folder_id=$1 AND user_id=$2", folder, target, role)
			if err == nil && tag.RowsAffected() == 0 {
				return w.ErrInvalid
			}
			if err != nil {
				return err
			}
			return change.record(ctx, tx, a.OwnerID, folder, target, "member_updated", before)
		}
		tag, err := tx.Exec(ctx, "DELETE FROM folder_members WHERE folder_id=$1 AND user_id=$2", folder, target)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return w.ErrInvalid
		}
		if _, err = tx.Exec(ctx, subtree+"UPDATE workspace_tasks SET version=version+1 WHERE folder_id IN (SELECT id FROM tree) AND id IN (SELECT task_id FROM task_assignees WHERE user_id=$2)", folder, target); err != nil {
			return err
		}
		for _, stmt := range []string{
			"DELETE FROM task_assignees WHERE user_id=$2",
			"DELETE FROM next_order WHERE user_id=$2",
			"DELETE FROM workspace_notification_outbox WHERE owner_id=$2 AND status IN ('pending','retrying','leased')",
		} {
			if _, err = tx.Exec(ctx, subtree+stmt+" AND task_id IN (SELECT id FROM workspace_tasks WHERE folder_id IN (SELECT id FROM tree))", folder, target); err != nil {
				return err
			}
		}
		for id, ids := range before.Assignees {
			t := before.Tasks[id]
			if t.Reminder != nil && before.Shares[t.FolderID].RootID == folder && slices.Contains(ids, target) {
				if err = notifications.SyncTaskRecipients(ctx, tx, id); err != nil {
					return err
				}
			}
		}
		return change.record(ctx, tx, a.OwnerID, folder, target, "member_removed", before)
	})
	if err == nil {
		r.notify(change.recipients, change.seq, "")
	}
	return err
}
