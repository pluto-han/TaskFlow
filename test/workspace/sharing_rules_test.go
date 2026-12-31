package workspace_test

import "testing"
import w "github.com/pluto-han/taskflow/internal/domain/workspace"

func TestSharingRules(t *testing.T) {
	if !w.Owner.CanWrite() || w.Owner.MemberRole() || !w.Editor.CanWrite() || w.Viewer.CanWrite() || w.Role("").CanWrite() {
		t.Fatal("role")
	}
	n := 1
	i := w.Invitation{ExpiresAt: 2, MaxUses: &n}
	if i.Status(1) != "valid" || i.Status(2) != "expired" {
		t.Fatal("expiry")
	}
	i.UseCount = 1
	if i.Status(1) != "exhausted" {
		t.Fatal("limit")
	}
	a := w.Assignment{TaskID: "00000000-0000-0000-0000-000000000001", AssigneeIDs: []string{"a"}}
	m := []w.Member{{UserID: "a"}}
	if !a.Valid(m) || a.Valid(nil) {
		t.Fatal("membership")
	}
	a.AssigneeIDs = append(a.AssigneeIDs, "a")
	if a.Valid(m) {
		t.Fatal("duplicate")
	}
}
