package applicationworkspace

import (
	"context"
	"strings"
	"time"

	w "github.com/pluto-han/taskflow/internal/domain/workspace"
)

func (s *Service) Templates(ctx context.Context, user string) ([]w.Template, error) {
	return s.repo.ListTemplates(ctx, user)
}

func (s *Service) SaveTemplate(ctx context.Context, user string, t w.Template) (w.Template, error) {
	t.Name = strings.TrimSpace(t.Name)
	if !t.Valid() {
		return w.Template{}, w.ErrInvalid
	}
	t.CreatedAt = time.Now().UnixMilli()
	t.UpdatedAt = t.CreatedAt
	return s.repo.SaveTemplate(ctx, user, t)
}

func (s *Service) DeleteTemplate(ctx context.Context, user, id string) error {
	if !w.ValidID(id) {
		return w.ErrInvalid
	}
	return s.repo.DeleteTemplate(ctx, user, id)
}
