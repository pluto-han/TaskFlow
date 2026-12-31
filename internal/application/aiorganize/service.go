package applicationaiorganize

import (
	"context"
	"errors"
	"slices"
	"strings"
	"time"
)

var ErrInvalid = errors.New("AI_INVALID_REQUEST")
var ErrMissing = errors.New("AI_NOT_CONFIGURED")

type Repository interface {
	Get(context.Context, string) (*Stored, error)
	Upsert(context.Context, string, Stored) error
	Delete(context.Context, string) error
}
type Cipher interface {
	Encrypt(string, string) ([]byte, []byte, error)
	Decrypt(string, []byte, []byte) (string, error)
	Hint(string) string
}
type Client interface {
	Validate(string) error
	TestConnection(context.Context, Model) error
	Chat(context.Context, Model, string, string, []string) (string, error)
}
type Service struct {
	repo    Repository
	cipher  Cipher
	client  Client
	private bool
}

func New(repo Repository, cipher Cipher, client Client, private bool) *Service {
	return &Service{repo: repo, cipher: cipher, client: client, private: private}
}

type Input struct {
	Settings
	APIKey *string `json:"api_key,omitempty"`
}
type Config struct {
	Settings
	Configured bool   `json:"configured"`
	HasAPIKey  bool   `json:"has_api_key"`
	Hint       string `json:"api_key_hint"`
	Private    bool   `json:"private_network_allowed"`
}

func Defaults() Settings {
	return Settings{ContextScope: "current_folder", DetectDependencies: true, SuggestDatesEstimates: true}
}
func (s *Service) view(v *Stored) Config {
	c := Config{Settings: Defaults(), Private: s.private}
	if v != nil {
		c.Settings = v.Settings
		c.Configured = true
		c.HasAPIKey = len(v.Ciphertext) > 0
		c.Hint = v.Hint
	}
	return c
}
func (s *Service) Get(ctx context.Context, user string) (Config, error) {
	v, e := s.repo.Get(ctx, user)
	return s.view(v), e
}
func (s *Service) Delete(ctx context.Context, user string) error { return s.repo.Delete(ctx, user) }
func (s *Service) prepare(ctx context.Context, user string, in Input, save bool) (Stored, error) {
	in.BaseURL = strings.TrimRight(strings.TrimSpace(in.BaseURL), "/")
	in.TextModel = strings.TrimSpace(in.TextModel)
	if in.ContextScope == "" {
		in.ContextScope = "current_folder"
	}
	if !slices.Contains([]string{"openai", "deepseek", "qwen", "ollama", "custom"}, in.Provider) || in.TextModel == "" || !slices.Contains([]string{"none", "current_folder", "workspace"}, in.ContextScope) {
		return Stored{}, ErrInvalid
	}
	v := Stored{Settings: in.Settings}
	if in.APIKey != nil && *in.APIKey != "" {
		key := *in.APIKey
		if strings.ContainsAny(key, "\r\n") || strings.TrimSpace(key) == "" {
			return Stored{}, ErrInvalid
		}
		if save {
			data, n, e := s.cipher.Encrypt(user, key)
			if e != nil {
				return Stored{}, e
			}
			v.Ciphertext, v.Nonce, v.Hint = data, n, s.cipher.Hint(key)
		}
	} else if in.APIKey == nil {
		old, e := s.repo.Get(ctx, user)
		if e != nil {
			return Stored{}, e
		}
		if old != nil && old.BaseURL == v.BaseURL && old.Provider == v.Provider {
			v.Ciphertext, v.Nonce, v.Hint = old.Ciphertext, old.Nonce, old.Hint
		}
	}
	if e := s.client.Validate(v.BaseURL); e != nil {
		return Stored{}, e
	}
	if v.Provider != "ollama" && len(v.Ciphertext) == 0 && (in.APIKey == nil || *in.APIKey == "") {
		return Stored{}, ErrInvalid
	}
	return v, nil
}
func (s *Service) Save(ctx context.Context, user string, in Input) (Config, error) {
	v, e := s.prepare(ctx, user, in, true)
	if e != nil {
		return Config{}, e
	}
	if e = s.repo.Upsert(ctx, user, v); e != nil {
		return Config{}, e
	}
	return s.view(&v), nil
}
func (s *Service) model(user string, v Stored) (Model, error) {
	m := Model{BaseURL: v.BaseURL, TextModel: v.TextModel, VisionModel: v.VisionModel}
	var e error
	if len(v.Ciphertext) > 0 {
		m.APIKey, e = s.cipher.Decrypt(user, v.Ciphertext, v.Nonce)
	}
	return m, e
}

type Probe struct {
	OK      bool  `json:"ok"`
	Latency int64 `json:"latency_ms"`
}

func (s *Service) TestConnection(ctx context.Context, user string, in Input) (Probe, error) {
	var v *Stored
	var e error
	if in.Provider == "" && in.BaseURL == "" && in.APIKey == nil {
		v, e = s.repo.Get(ctx, user)
	} else {
		var candidate Stored
		candidate, e = s.prepare(ctx, user, in, false)
		v = &candidate
	}
	if e != nil {
		return Probe{}, e
	}
	if v == nil {
		return Probe{}, ErrMissing
	}
	m, e := s.model(user, *v)
	if e != nil {
		return Probe{}, e
	}
	// An unsaved probe uses the submitted key only for this request.
	if in.APIKey != nil {
		m.APIKey = *in.APIKey
	}
	start := time.Now()
	e = s.client.TestConnection(ctx, m)
	return Probe{e == nil, time.Since(start).Milliseconds()}, e
}
