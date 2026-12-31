package domainworkspace

import "context"

type Repository interface {
	Sharing(context.Context, string, string) (Sharing, error)
	ChangeMember(context.Context, string, string, string, Role) error
	ReplaceInvitation(context.Context, string, string, *Invitation, []byte) error
	PreviewInvitation(context.Context, []byte) (Preview, error)
	AcceptInvitation(context.Context, string, []byte) (string, error)
	ListTemplates(context.Context, string) ([]Template, error)
	SaveTemplate(context.Context, string, Template) (Template, error)
	DeleteTemplate(context.Context, string, string) error
	LoadSnapshot(context.Context, string) (Snapshot, error)
	LoadChanges(context.Context, string, int64, int) (int64, []Batch, bool, error)
	Apply(context.Context, string, Request, []byte) (Batch, error)
	History(context.Context, string, int) ([]Batch, error)
	CreateToken(context.Context, Token, []byte) error
	AuthenticateToken(context.Context, []byte, int64) (Token, error)
	ListTokens(context.Context, string) ([]Token, error)
	RevokeToken(context.Context, string, string, int64) error
}
