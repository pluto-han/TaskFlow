package domainworkspace

import (
	"errors"

	g "github.com/pluto-han/taskflow/internal/domain/graph"
)

var (
	ErrInvalid             = errors.New("invalid workspace operation")
	ErrInvalidTimeboxing   = errors.New("invalid task estimate or schedule")
	ErrInvalidPrefs        = errors.New("invalid workspace preferences")
	ErrInvalidPriority     = errors.New("invalid task priority")
	ErrConflict            = errors.New("workspace entity conflict")
	ErrIdempotencyConflict = errors.New("mutation ID already used for a different request")
	ErrUndoConflict        = errors.New("mutation cannot be undone")
	ErrResyncRequired      = errors.New("a fresh snapshot is required")
	ErrReadOnlyToken       = errors.New("write scope required")
	ErrUnauthorized        = errors.New("invalid API token")
)

type CycleError struct{ Path []string }

func (*CycleError) Error() string { return "dependency cycle" }

type Operation struct {
	AssigneeIDs       []string
	Type              string
	Folder            g.Folder
	Task              g.Task
	Edge              g.Edge
	Timezone, SortKey string
	ExpectedVersion   int64
	Prefs             *g.WorkspacePrefs
}

type Request struct {
	ID        string
	Ops       []Operation
	UndoOfSeq int64
	Actor     string
}

type Snapshot struct {
	Seq   int64
	Board g.Board
	View  g.View
}

// Effects contains only changed rows. Keys present on just one side
// represent creations or deletions. The inverse swaps the sides.
type Effects struct {
	Events        []ShareEvent
	Before, After g.Board
	Parts         map[string]Effects
}

type Batch struct {
	ID                        string
	Seq, UndoOfSeq, CreatedAt int64
	Effects                   Effects
	Actor                     string
}

type Token struct {
	ID, UserID, Name, Scope          string
	CreatedAt                        int64
	LastUsedAt, RevokedAt, ExpiresAt *int64
}
