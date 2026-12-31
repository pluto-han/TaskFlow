package account_test

import (
	"context"
	app "github.com/pluto-han/taskflow/internal/application/account"
	a "github.com/pluto-han/taskflow/internal/domain/account"
	"testing"
)

type taken struct{ a.Repository }

func (taken) UpdateHandle(context.Context, string, string) error { return a.ErrHandleTaken }
func TestHandle(t *testing.T) {
	s := app.New(taken{}, nil)
	for _, h := range []string{"a", "-bad", "Mixed", "@name", "a.b", "123456789012345678901234567890123"} {
		if s.UpdateHandle(t.Context(), "id", h) != a.ErrInvalidHandle {
			t.Fatal(h)
		}
	}
	if s.UpdateHandle(t.Context(), "id", "alex_1-2") != a.ErrHandleTaken {
		t.Fatal("expected conflict")
	}
}
