package infraworkspace

import (
	"context"
	"errors"
	"github.com/jackc/pgx/v5"
	w "github.com/pluto-han/taskflow/internal/domain/workspace"
)

const subtree = `WITH RECURSIVE tree(id) AS (
 SELECT id FROM folders WHERE id=$1
 UNION ALL SELECT f.id FROM folders f JOIN tree t ON f.parent_id=t.id
) `
const sharedRoots = `SELECT folder_id FROM folder_members UNION SELECT folder_id FROM folder_invitations
 WHERE revoked_at IS NULL AND expires_at>extract(epoch FROM clock_timestamp())*1000 AND (max_uses IS NULL OR use_count<max_uses)`

func ResolveFolderAccess(ctx context.Context, tx pgx.Tx, actor, folder string) (w.FolderAccess, error) {
	var a w.FolderAccess
	if !w.ValidID(folder) {
		return a, w.ErrInvalid
	}
	err := tx.QueryRow(ctx, `WITH RECURSIVE ancestors AS (
 SELECT id,parent_id,owner_id FROM folders WHERE id=$1
 UNION ALL SELECT f.id,f.parent_id,f.owner_id FROM folders f JOIN ancestors a ON f.id=a.parent_id
 ) SELECT owner_id::text,coalesce(r.folder_id::text,''),CASE WHEN owner_id=$2 THEN 'owner' ELSE coalesce(m.role,'') END
 FROM ancestors a LEFT JOIN (`+sharedRoots+`) r ON r.folder_id=a.id
 LEFT JOIN folder_members m ON m.folder_id=r.folder_id AND m.user_id=$2
 ORDER BY r.folder_id NULLS LAST LIMIT 1`, folder, actor).Scan(&a.OwnerID, &a.ShareRootID, &a.Role)
	if errors.Is(err, pgx.ErrNoRows) || err == nil && a.Role == "" {
		return w.FolderAccess{}, w.ErrForbidden
	}
	return a, err
}

func CheckShareRoot(ctx context.Context, tx pgx.Tx, actor, folder string) error {
	a, err := ResolveFolderAccess(ctx, tx, actor, folder)
	if err != nil {
		return err
	}
	if a.Role != w.Owner {
		return w.ErrForbidden
	}
	if a.ShareRootID != "" && a.ShareRootID != folder {
		return w.ErrInvalid
	}
	var nested bool
	err = tx.QueryRow(ctx, subtree+`SELECT EXISTS(SELECT FROM tree JOIN (`+sharedRoots+`) r ON r.folder_id=tree.id WHERE tree.id<>$1)`, folder).Scan(&nested)
	if nested {
		return w.ErrInvalid
	}
	return err
}
