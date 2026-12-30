package interfaceshttpworkspace

import (
	"github.com/gin-gonic/gin"
	w "github.com/pluto-han/taskflow/internal/domain/workspace"
)

type template struct {
	ID         string         `json:"id"`
	Name       string         `json:"name"`
	Icon       string         `json:"icon"`
	Color      string         `json:"color"`
	AnchorMode string         `json:"anchor_mode"`
	Tasks      []templateTask `json:"tasks"`
	Edges      []templateEdge `json:"edges"`
	CreatedAt  int64          `json:"created_at"`
	UpdatedAt  int64          `json:"updated_at"`
}

type templateTask struct {
	Key         string `json:"key"`
	Title       string `json:"title"`
	Description string `json:"description,omitempty"`
	EstimateMin *int   `json:"estimate_min,omitempty"`
	Priority    string `json:"priority,omitempty"`
	OffsetDays  *int   `json:"offset_days"`
}

type templateEdge struct {
	BeforeKey string `json:"before_key"`
	AfterKey  string `json:"after_key"`
}

func templateDTO(t w.Template) template {
	out := template{ID: t.ID, Name: t.Name, Icon: t.Icon, Color: t.Color, AnchorMode: t.AnchorMode, CreatedAt: t.CreatedAt, UpdatedAt: t.UpdatedAt,
		Tasks: make([]templateTask, len(t.Tasks)), Edges: make([]templateEdge, len(t.Edges))}
	for i, v := range t.Tasks {
		out.Tasks[i] = templateTask(v)
	}
	for i, v := range t.Edges {
		out.Edges[i] = templateEdge(v)
	}
	return out
}

func (h *Handler) listTemplates(c *gin.Context) {
	list, err := h.service.Templates(c.Request.Context(), user(c))
	if err != nil {
		fail(c, err)
		return
	}
	out := make([]template, len(list))
	for i, v := range list {
		out[i] = templateDTO(v)
	}
	c.JSON(200, gin.H{"templates": out})
}

func (h *Handler) saveTemplate(c *gin.Context) {
	var in template
	if !decode(c, &in, false) {
		return
	}
	if in.Edges == nil {
		fail(c, w.ErrInvalid)
		return
	}
	t := w.Template{ID: in.ID, Name: in.Name, Icon: in.Icon, Color: in.Color, AnchorMode: in.AnchorMode,
		Tasks: make([]w.TemplateTask, len(in.Tasks)), Edges: make([]w.TemplateEdge, len(in.Edges))}
	for i, v := range in.Tasks {
		t.Tasks[i] = w.TemplateTask(v)
	}
	for i, v := range in.Edges {
		t.Edges[i] = w.TemplateEdge(v)
	}
	saved, err := h.service.SaveTemplate(c.Request.Context(), user(c), t)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(200, templateDTO(saved))
}

func (h *Handler) deleteTemplate(c *gin.Context) {
	if err := h.service.DeleteTemplate(c.Request.Context(), user(c), c.Param("id")); err != nil {
		fail(c, err)
		return
	}
	c.Status(204)
}
