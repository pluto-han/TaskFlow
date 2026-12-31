package applicationworkspace

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	g "github.com/pluto-han/taskflow/internal/domain/graph"
	w "github.com/pluto-han/taskflow/internal/domain/workspace"
)

type Service struct{ repo w.Repository }

func New(repo w.Repository) *Service { return &Service{repo} }

func (s *Service) Snapshot(ctx context.Context, user string) (w.Snapshot, error) {
	snap, err := s.repo.LoadSnapshot(ctx, user)
	if err != nil {
		return snap, err
	}
	snap.View, err = snap.Board.Now(time.Now())
	return snap, err
}

func (s *Service) Changes(ctx context.Context, user string, since int64, limit int) (int64, []w.Batch, bool, error) {
	if limit < 1 || limit > 500 {
		return 0, nil, false, w.ErrInvalid
	}
	return s.repo.LoadChanges(ctx, user, since, limit)
}

func (s *Service) History(ctx context.Context, user string, limit int) ([]w.Batch, error) {
	if limit < 1 || limit > 500 {
		return nil, w.ErrInvalid
	}
	return s.repo.History(ctx, user, limit)
}

func uuid(data []byte) string {
	data[6] = data[6]&15 | 64
	data[8] = data[8]&63 | 128
	return fmt.Sprintf("%x-%x-%x-%x-%x", data[:4], data[4:6], data[6:8], data[8:10], data[10:16])
}

func NewID() string {
	var data [16]byte
	rand.Read(data[:])
	return uuid(data[:])
}

func normalizeActor(actor string) string {
	runes := []rune(strings.TrimSpace(actor))
	return string(runes[:min(len(runes), 64)])
}

func ValidTimeboxing(t g.Task) bool {
	if t.EstimateMin != nil && (*t.EstimateMin < 1 || *t.EstimateMin > 1440) {
		return false
	}
	start, duration := t.ScheduledStartMin, t.ScheduledDurationMin
	if t.ScheduledDate == "" {
		return start == nil && duration == nil
	}
	if _, err := time.Parse(time.DateOnly, t.ScheduledDate); err != nil {
		return false
	}
	if start == nil && duration == nil {
		return true
	}
	return start != nil && *start >= 0 && *start < 1440 &&
		duration != nil && *duration >= 1 && *duration <= 1440
}

func (s *Service) apply(ctx context.Context, user string, r w.Request) (w.Batch, error) {
	if !w.ValidID(r.ID) {
		return w.Batch{}, w.ErrInvalid
	}
	r.Actor = normalizeActor(r.Actor)
	// Keep pre-version-check hashes stable and exclude mutable actor names.
	// Omit new zero-valued fields only for hashing to retain the legacy JSON bytes.
	type hashFolder struct {
		g.Folder
		Pinned bool `json:",omitempty"`
	}
	type hashTask struct {
		g.Task
		Priority             string      `json:",omitempty"`
		EstimateMin          *int        `json:",omitempty"`
		ScheduledDate        string      `json:",omitempty"`
		ScheduledStartMin    *int        `json:",omitempty"`
		ScheduledDurationMin *int        `json:",omitempty"`
		BlockNote            string      `json:",omitempty"`
		BlockedAt            int64       `json:",omitempty"`
		Reminder             *g.Reminder `json:",omitempty"`
	}
	type hashOperation struct {
		AssigneeIDs       []string `json:",omitempty"`
		Type              string
		Folder            hashFolder
		Task              hashTask
		Edge              g.Edge
		Timezone, SortKey string
		ExpectedVersion   int64             `json:",omitempty"`
		Prefs             *g.WorkspacePrefs `json:",omitempty"`
	}
	var ops []hashOperation
	for _, op := range r.Ops {
		if !ValidTimeboxing(op.Task) {
			return w.Batch{}, w.ErrInvalidTimeboxing
		}
		switch op.Task.Priority {
		case "", "low", "medium", "high":
		default:
			return w.Batch{}, w.ErrInvalidPriority
		}
		ops = append(ops, hashOperation{
			AssigneeIDs: op.AssigneeIDs, Type: op.Type, Folder: hashFolder{op.Folder, op.Folder.Pinned},
			Task: hashTask{
				Task: op.Task, Priority: op.Task.Priority, EstimateMin: op.Task.EstimateMin,
				ScheduledDate: op.Task.ScheduledDate, ScheduledStartMin: op.Task.ScheduledStartMin,
				ScheduledDurationMin: op.Task.ScheduledDurationMin,
				BlockNote:            op.Task.BlockNote, BlockedAt: op.Task.BlockedAt,
				Reminder: op.Task.Reminder,
			},
			Edge: op.Edge, Timezone: op.Timezone, SortKey: op.SortKey,
			ExpectedVersion: op.ExpectedVersion, Prefs: op.Prefs,
		})
	}
	raw, err := json.Marshal(struct {
		ID        string
		Ops       []hashOperation
		UndoOfSeq int64
	}{r.ID, ops, r.UndoOfSeq})
	if err != nil {
		return w.Batch{}, err
	}
	hash := sha256.Sum256(raw)
	return s.repo.Apply(ctx, user, r, hash[:])
}

func (s *Service) Mutate(ctx context.Context, user, id string, ops []w.Operation) (w.Batch, error) {
	return s.MutateAs(ctx, user, "", id, ops)
}

func (s *Service) MutateAs(ctx context.Context, user, actor, id string, ops []w.Operation) (w.Batch, error) {
	if len(ops) == 0 {
		return w.Batch{}, w.ErrInvalid
	}
	return s.apply(ctx, user, w.Request{ID: id, Actor: actor, Ops: ops})
}

func (s *Service) Undo(ctx context.Context, user, id string, seq int64) (w.Batch, error) {
	return s.UndoAs(ctx, user, "", id, seq)
}

func (s *Service) UndoAs(ctx context.Context, user, actor, id string, seq int64) (w.Batch, error) {
	if seq <= 0 {
		return w.Batch{}, w.ErrInvalid
	}
	return s.apply(ctx, user, w.Request{ID: id, Actor: actor, UndoOfSeq: seq})
}

func (s *Service) ExamplePlan(ctx context.Context, user, id string) (w.Batch, error) {
	return s.ExamplePlanAs(ctx, user, "", id)
}

func (s *Service) ExamplePlanAs(ctx context.Context, user, actor, id string) (w.Batch, error) {
	// Reproduce the same entity IDs and hash if the response was lost.
	derive := func(label string) string {
		h := sha256.Sum256([]byte(user + ":" + id + ":" + label))
		return uuid(h[:])
	}
	folder := derive("Ship v1.0")
	ops := []w.Operation{{Type: "create_folder", Folder: g.Folder{ID: folder, Name: "Ship v1.0"}}}
	titles := []string{"Plan release", "Reserve domain", "Write docs", "QA", "Launch"}
	for i, title := range titles {
		ops = append(ops, w.Operation{Type: "create_task", Task: g.Task{ID: derive(title), FolderID: folder, Title: title, SortKey: fmt.Sprintf("a%d", i)}})
	}
	for _, pair := range [][2]int{{0, 1}, {0, 2}, {2, 3}, {1, 4}, {3, 4}} {
		ops = append(ops, w.Operation{Type: "add_dependency", Edge: g.Edge{BeforeID: derive(titles[pair[0]]), AfterID: derive(titles[pair[1]])}})
	}
	return s.MutateAs(ctx, user, actor, id, ops)
}

func (s *Service) CreateToken(ctx context.Context, user, name, scope string, expires *int64) (w.Token, string, error) {
	now := time.Now().UnixMilli()
	if strings.TrimSpace(name) == "" || scope != "read" && scope != "write" || expires != nil && *expires <= now {
		return w.Token{}, "", w.ErrInvalid
	}
	var data [32]byte
	rand.Read(data[:])
	secret := "tf_" + base64.RawURLEncoding.EncodeToString(data[:])
	hash := sha256.Sum256([]byte(secret))
	token := w.Token{ID: NewID(), UserID: user, Name: name, Scope: scope, CreatedAt: now, ExpiresAt: expires}
	if err := s.repo.CreateToken(ctx, token, hash[:]); err != nil {
		return w.Token{}, "", err
	}
	return token, secret, nil
}

func (s *Service) AuthenticateIdentity(ctx context.Context, secret string) (w.Token, error) {
	hash := sha256.Sum256([]byte(secret))
	return s.repo.AuthenticateToken(ctx, hash[:], time.Now().UnixMilli())
}

func (s *Service) Authenticate(ctx context.Context, secret string, write bool) (string, error) {
	token, err := s.AuthenticateIdentity(ctx, secret)
	if err != nil {
		return "", err
	}
	if write && token.Scope != "write" {
		return "", w.ErrReadOnlyToken
	}
	return token.UserID, nil
}

func (s *Service) Tokens(ctx context.Context, user string) ([]w.Token, error) {
	return s.repo.ListTokens(ctx, user)
}

func (s *Service) Revoke(ctx context.Context, user, id string) error {
	if !w.ValidID(id) {
		return w.ErrInvalid
	}
	return s.repo.RevokeToken(ctx, user, id, time.Now().UnixMilli())
}

// SetWake wires the local sync hub at startup.
func (s *Service) SetWake(fn func(string, int64)) {
	if repo, ok := s.repo.(interface{ SetWake(func(string, int64)) }); ok {
		repo.SetWake(fn)
	}
}
