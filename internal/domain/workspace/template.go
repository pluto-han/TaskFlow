package domainworkspace

import (
	"strings"

	g "github.com/pluto-han/taskflow/internal/domain/graph"
)

type Template struct {
	ID, Name, Icon, Color, AnchorMode string
	Tasks                             []TemplateTask
	Edges                             []TemplateEdge
	CreatedAt, UpdatedAt              int64
}

type TemplateTask struct {
	Key, Title, Description string
	EstimateMin             *int
	Priority                string
	OffsetDays              *int
}

type TemplateEdge struct{ BeforeKey, AfterKey string }

func (t Template) Valid() bool {
	if !ValidID(t.ID) || strings.TrimSpace(t.Name) == "" || len(t.Tasks) == 0 || t.Edges == nil {
		return false
	}
	if strings.ContainsRune(t.Name, 0) || strings.ContainsRune(t.Icon, 0) || strings.ContainsRune(t.Color, 0) {
		return false
	}
	if t.AnchorMode != "start" && t.AnchorMode != "end" && t.AnchorMode != "none" {
		return false
	}
	keys := make(map[string]bool, len(t.Tasks))
	for _, task := range t.Tasks {
		if strings.TrimSpace(task.Key) == "" || keys[task.Key] || strings.TrimSpace(task.Title) == "" {
			return false
		}
		if strings.ContainsRune(task.Key, 0) || strings.ContainsRune(task.Title, 0) || strings.ContainsRune(task.Description, 0) {
			return false
		}
		keys[task.Key] = true
		if n := task.EstimateMin; n != nil && (*n < 1 || *n > 1440) {
			return false
		}
		switch task.Priority {
		case "", "low", "medium", "high":
		default:
			return false
		}
		if d := task.OffsetDays; d != nil && (t.AnchorMode == "none" || t.AnchorMode == "start" && *d < 0 || t.AnchorMode == "end" && *d > 0) {
			return false
		}
	}
	seen := make(map[TemplateEdge]bool, len(t.Edges))
	edges := make([]g.Edge, 0, len(t.Edges))
	for _, edge := range t.Edges {
		if !keys[edge.BeforeKey] || !keys[edge.AfterKey] || seen[edge] {
			return false
		}
		seen[edge] = true
		edges = append(edges, g.Edge{BeforeID: edge.BeforeKey, AfterID: edge.AfterKey})
	}
	return g.Acyclic(edges)
}
