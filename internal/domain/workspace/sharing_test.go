package domainworkspace

import "testing"

func TestSharingRules(t *testing.T) {
	if !Owner.CanWrite() || Owner.MemberRole() || !Editor.CanWrite() || Viewer.CanWrite() || Role("").CanWrite() {
		t.Fatal("role")
	}
	n := 1
	i := Invitation{ExpiresAt: 2, MaxUses: &n}
	if i.Status(1) != "valid" || i.Status(2) != "expired" {
		t.Fatal("expiry")
	}
	i.UseCount = 1
	if i.Status(1) != "exhausted" {
		t.Fatal("limit")
	}
	a := Assignment{"00000000-0000-0000-0000-000000000001", []string{"a"}}
	m := []Member{{UserID: "a"}}
	if !a.Valid(m) || a.Valid(nil) {
		t.Fatal("membership")
	}
	a.AssigneeIDs = append(a.AssigneeIDs, "a")
	if a.Valid(m) {
		t.Fatal("duplicate")
	}
}
