package domainworkspace

import "context"

type Repository interface {
	LoadSnapshot(context.Context, string) (Snapshot, error)
	LoadChanges(context.Context, string, int64, int) (int64, []Batch, bool, error)
	Apply(context.Context, string, Request, []byte) (Batch, error)
	History(context.Context, string, int) ([]Batch, error)
	CreateToken(context.Context, Token, []byte) error
	AuthenticateToken(context.Context, []byte, int64) (Token, error)
	ListTokens(context.Context, string) ([]Token, error)
	RevokeToken(context.Context, string, string, int64) error
}
