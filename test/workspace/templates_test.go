package workspace_test

import (
	"context"
	"encoding/json"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"

	app "github.com/pluto-han/taskflow/internal/application/workspace"
	w "github.com/pluto-han/taskflow/internal/domain/workspace"
)

func releaseTemplate() w.Template {
	days, minutes := -3, 30
	return w.Template{ID: app.NewID(), Name: "Release", Icon: "folder", Color: "#abc", AnchorMode: "end",
		Tasks: []w.TemplateTask{{Key: "a", Title: "Build", Description: "Compile", EstimateMin: &minutes, Priority: "high", OffsetDays: &days}, {Key: "b", Title: "Ship"}},
		Edges: []w.TemplateEdge{{BeforeKey: "a", AfterKey: "b"}}}
}

func TestTemplateValidation(t *testing.T) {
	if !releaseTemplate().Valid() {
		t.Fatal("valid template rejected")
	}
	for name, change := range map[string]func(*w.Template){
		"id":        func(v *w.Template) { v.ID = "bad" },
		"name":      func(v *w.Template) { v.Name = " " },
		"anchor":    func(v *w.Template) { v.AnchorMode = "other" },
		"start":     func(v *w.Template) { v.AnchorMode = "start" },
		"none":      func(v *w.Template) { v.AnchorMode = "none" },
		"end":       func(v *w.Template) { *v.Tasks[0].OffsetDays = 1 },
		"key":       func(v *w.Template) { v.Tasks[1].Key = "a" },
		"title":     func(v *w.Template) { v.Tasks[0].Title = " " },
		"estimate":  func(v *w.Template) { *v.Tasks[0].EstimateMin = 0 },
		"priority":  func(v *w.Template) { v.Tasks[0].Priority = "urgent" },
		"unknown":   func(v *w.Template) { v.Edges[0].AfterKey = "c" },
		"duplicate": func(v *w.Template) { v.Edges = append(v.Edges, v.Edges[0]) },
		"cycle":     func(v *w.Template) { v.Edges = append(v.Edges, w.TemplateEdge{BeforeKey: "b", AfterKey: "a"}) },
	} {
		v := releaseTemplate()
		change(&v)
		if v.Valid() {
			t.Errorf("accepted invalid %s", name)
		}
	}
}

func TestTemplatePersistence(t *testing.T) {
	p, s := database(t)
	a, b := user(t, p), user(t, p)
	ctx := t.Context()
	v, err := s.SaveTemplate(ctx, a, releaseTemplate())
	if err != nil {
		t.Fatal(err)
	}
	created := v.CreatedAt
	v.Name = "Updated"
	v.Tasks[0].Title = "Test"
	v, err = s.SaveTemplate(ctx, a, v)
	if err != nil || v.CreatedAt != created {
		t.Fatal(v, err)
	}
	if got, err := s.Templates(ctx, b); err != nil || len(got) != 0 {
		t.Fatal(got, err)
	}
	other := v
	other.Name = "Other"
	if _, err = s.SaveTemplate(ctx, b, other); err != nil {
		t.Fatal(err)
	}
	if err = s.DeleteTemplate(ctx, b, v.ID); err != nil {
		t.Fatal(err)
	}
	if got, err := s.Templates(ctx, b); err != nil || len(got) != 0 {
		t.Fatal(got, err)
	}
	if got, err := s.Templates(ctx, a); err != nil || !reflect.DeepEqual(got, []w.Template{v}) {
		t.Fatal(got, err)
	}
}

type templateRepo struct {
	stub
	saved w.Template
}

func (r *templateRepo) SaveTemplate(_ context.Context, _ string, v w.Template) (w.Template, error) {
	r.saved = v
	return v, nil
}
func (r *templateRepo) ListTemplates(context.Context, string) ([]w.Template, error) {
	if r.saved.ID == "" {
		return nil, nil
	}
	return []w.Template{r.saved}, nil
}
func (r *templateRepo) DeleteTemplate(_ context.Context, _, id string) error {
	if id == r.saved.ID {
		r.saved = w.Template{}
	}
	return nil
}

func TestTemplateHTTP(t *testing.T) {
	repo := new(templateRepo)
	s := app.New(repo)
	h := api(s)
	_, secret, err := s.CreateToken(t.Context(), "user", "writer", "write", nil)
	if err != nil {
		t.Fatal(err)
	}
	call := func(method, path, body string, status int) string {
		t.Helper()
		req := httptest.NewRequest(method, "/v1/templates"+path, strings.NewReader(body))
		req.Header.Set("Authorization", "Bearer "+secret)
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if rec.Code != status {
			t.Fatalf("%d: %s", rec.Code, rec.Body)
		}
		return rec.Body.String()
	}
	id := app.NewID()
	body := `{"id":"` + id + `","name":"Release","anchor_mode":"end","tasks":[{"key":"a","title":"Build","offset_days":-3},{"key":"b","title":"Ship"}],"edges":[{"before_key":"a","after_key":"b"}]}`
	call("POST", "", strings.Replace(body, "-3", "1", 1), 400)
	call("DELETE", "/bad", "", 400)
	saved := call("POST", "", body, 200)
	var result struct {
		ID      string
		Created int64 `json:"created_at"`
	}
	if err := json.Unmarshal([]byte(saved), &result); err != nil || result.ID != id || result.Created <= 0 || !strings.Contains(saved, `"offset_days":-3`) {
		t.Fatal(saved, err)
	}
	if got := call("GET", "", "", 200); got != `{"templates":[`+saved+`]}` {
		t.Fatal(got)
	}
	repo.token.Scope = "read"
	call("DELETE", "/"+id, "", 403)
	call("POST", "", body, 403)
	repo.token.Scope = "write"
	call("DELETE", "/"+id, "", 204)
	if got := call("GET", "", "", 200); got != `{"templates":[]}` {
		t.Fatal(got)
	}
}
