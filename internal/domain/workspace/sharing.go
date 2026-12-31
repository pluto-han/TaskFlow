package domainworkspace

import "errors"

var ErrForbidden = errors.New("folder access denied")
var ErrInvitation = errors.New("invitation unavailable")

type Role string

const (
	Owner  Role = "owner"
	Editor Role = "editor"
	Viewer Role = "viewer"
)

func (r Role) CanWrite() bool   { return r == Owner || r == Editor }
func (r Role) MemberRole() bool { return r == Editor || r == Viewer }

type FolderAccess struct {
	OwnerID, ShareRootID string
	Role                 Role
}
type Member struct {
	UserID        string
	Handle        string
	Role          Role
	AssignedCount int
}
type Assignment struct {
	TaskID      string
	AssigneeIDs []string
}

func (a Assignment) Valid(members []Member) bool {
	allowed := map[string]bool{}
	for _, m := range members {
		allowed[m.UserID] = true
	}
	for _, id := range a.AssigneeIDs {
		if !allowed[id] {
			return false
		}
		delete(allowed, id)
	}
	return ValidID(a.TaskID)
}

type Invitation struct {
	Role      Role
	ExpiresAt int64
	MaxUses   *int
	UseCount  int
	RevokedAt *int64
}

func (i Invitation) Status(now int64) string {
	switch {
	case i.RevokedAt != nil:
		return "revoked"
	case now >= i.ExpiresAt:
		return "expired"
	case i.MaxUses != nil && i.UseCount >= *i.MaxUses:
		return "exhausted"
	default:
		return "valid"
	}
}

type Preview struct {
	Status      string
	FolderName  string
	OwnerHandle string
	OwnerName   string
	Role        Role
	MemberCount int
	TaskCount   int
}

type Sharing struct {
	FolderID   string
	Role       Role
	Members    []Member
	Invitation *Invitation
}

type ShareEvent struct {
	Type, FolderID, UserID string
	FolderIDs, TaskIDs     []string
}
