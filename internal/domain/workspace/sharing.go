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
	UserID        string `json:"user_id"`
	Handle        string `json:"handle"`
	Role          Role   `json:"role"`
	AssignedCount int    `json:"assigned_count"`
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
	Role      Role   `json:"role"`
	ExpiresAt int64  `json:"expires_at"`
	MaxUses   *int   `json:"max_uses"`
	UseCount  int    `json:"use_count"`
	RevokedAt *int64 `json:"-"`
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
	Status      string `json:"status"`
	FolderName  string `json:"folder_name"`
	OwnerHandle string `json:"owner_handle"`
	OwnerName   string `json:"owner_name"`
	Role        Role   `json:"role"`
	MemberCount int    `json:"member_count"`
	TaskCount   int    `json:"task_count"`
}

type Sharing struct {
	FolderID   string      `json:"folder_id"`
	Role       Role        `json:"role"`
	Members    []Member    `json:"members"`
	Invitation *Invitation `json:"invitation,omitempty"`
}
