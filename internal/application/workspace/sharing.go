package applicationworkspace

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	w "github.com/pluto-han/taskflow/internal/domain/workspace"
	"time"
)

func inviteHash(token string) []byte { h := sha256.Sum256([]byte(token)); return h[:] }
func (s *Service) Invite(ctx context.Context, user, folder string, role w.Role, days int, maxUses *int) (w.Invitation, string, error) {
	if !role.MemberRole() || days < 1 || days > 365 || maxUses != nil && (*maxUses < 1 || *maxUses > 2147483647) {
		return w.Invitation{}, "", w.ErrInvalid
	}
	i := w.Invitation{Role: role, ExpiresAt: time.Now().AddDate(0, 0, days).UnixMilli(), MaxUses: maxUses}
	var buf [32]byte
	rand.Read(buf[:])
	token := base64.RawURLEncoding.EncodeToString(buf[:])
	if err := s.repo.ReplaceInvitation(ctx, user, folder, &i, inviteHash(token)); err != nil {
		return w.Invitation{}, "", err
	}
	return i, token, nil
}
func (s *Service) RevokeInvitation(ctx context.Context, user, folder string) error {
	return s.repo.ReplaceInvitation(ctx, user, folder, nil, nil)
}
func (s *Service) PreviewInvitation(ctx context.Context, token string) (w.Preview, error) {
	return s.repo.PreviewInvitation(ctx, inviteHash(token))
}
func (s *Service) AcceptInvitation(ctx context.Context, user, token string) (string, error) {
	return s.repo.AcceptInvitation(ctx, user, inviteHash(token))
}

func (s *Service) Sharing(ctx context.Context, user, folder string) (w.Sharing, error) {
	return s.repo.Sharing(ctx, user, folder)
}
func (s *Service) ChangeMember(ctx context.Context, user, folder, target string, role w.Role) error {
	if !w.ValidID(target) || !w.ValidID(folder) || role != "" && !role.MemberRole() {
		return w.ErrInvalid
	}
	return s.repo.ChangeMember(ctx, user, folder, target, role)
}
