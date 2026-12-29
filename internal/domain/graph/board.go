package domaingraph

import (
	"cmp"
	"errors"
	"slices"
	"time"
)

func deadline(t Task) string {
	d := cmp.Or(t.DueFrom, t.Due)
	if len(d) == 10 {
		if t.DueFrom != "" {
			return d + "T00:00"
		}
		return d + "T24:00"
	}
	return d
}

func optional(v string) string { return cmp.Or(v, "~") }

type folderInfo struct {
	rank             int
	archived, hidden bool
}

func (b Board) folderOrder() map[string]folderInfo {
	children := map[string][]string{}
	for id, f := range b.Folders {
		children[f.ParentID] = append(children[f.ParentID], id)
	}
	// Reserve the zero value for Inbox (""): visible, active and ranked before all folders.
	info := map[string]folderInfo{}
	var visit func(string)
	visit = func(parent string) {
		ids := children[parent]
		slices.SortFunc(ids, func(a, c string) int {
			return cmp.Or(cmp.Compare(b.Folders[a].SortKey, b.Folders[c].SortKey), cmp.Compare(a, c))
		})
		for _, id := range ids {
			if id == "" {
				continue
			}
			f := b.Folders[id]
			info[id] = folderInfo{len(info) + 1, info[parent].archived || f.Archived, info[parent].hidden || f.HiddenFromNext}
			visit(id)
		}
	}
	visit("")
	return info
}

// Now derives a fresh view at the supplied instant, even when seq hasn't changed.
func (b Board) Now(at time.Time) (View, error) {
	zone, err := time.LoadLocation(cmp.Or(b.Timezone, "UTC"))
	if err != nil {
		return View{}, err
	}
	today := at.In(zone).Format(time.DateOnly)
	ids := make([]string, 0, len(b.Tasks))
	for id := range b.Tasks {
		ids = append(ids, id)
	}
	g := index(ids, b.Edges)
	order := g.topo()
	folders := b.folderOrder()
	if len(order) != len(g.in) || len(g.in) != len(ids) || len(folders) != len(b.Folders) {
		return View{}, errors.New("invalid board")
	}
	summaries := map[string]Summary{}
	for _, id := range order {
		t := b.Tasks[id]
		s := Summary{NotStarted: t.StartDate > today, EffectiveDeadline: deadline(t)}
		for _, p := range g.in[id] {
			if !b.Tasks[p].Closed() {
				s.WaitingOn++
			}
			s.Steps.Step = max(s.Steps.Step, summaries[p].Steps.Step)
		}
		if len(g.in[id])+len(g.out[id]) > 0 {
			s.Steps.Step++
		}
		switch {
		case t.Closed():
			s.Status = t.Status
		case t.Archived || folders[t.FolderID].archived:
			s.Status = "archived"
		case t.Paused:
			s.Status = "paused"
		case s.NotStarted || s.WaitingOn > 0:
			s.Status = "waiting"
		default:
			s.Status = "ready"
		}
		summaries[id] = s
	}
	next := []string{}
	for _, id := range slices.Backward(order) {
		s := summaries[id]
		t := b.Tasks[id]
		s.Steps.Total = s.Steps.Step
		for _, child := range g.out[id] {
			c := summaries[child]
			s.Steps.Total = max(s.Steps.Total, s.Steps.Step+1+c.Steps.Total-c.Steps.Step)
			if b.Tasks[child].Closed() {
				continue
			}
			if !t.Closed() && c.Status == "waiting" && !c.NotStarted && c.WaitingOn == 1 {
				s.Unlocks++
			}
			if optional(c.EffectiveDeadline) < optional(s.EffectiveDeadline) {
				s.EffectiveDeadline = c.EffectiveDeadline
			}
		}
		summaries[id] = s
		if s.Status == "ready" && !folders[t.FolderID].hidden {
			next = append(next, id)
		}
	}
	slices.SortFunc(next, func(i, j string) int {
		a, c := b.Tasks[i], b.Tasks[j]
		return cmp.Or(cmp.Compare(optional(summaries[i].EffectiveDeadline), optional(summaries[j].EffectiveDeadline)),
			cmp.Compare(optional(b.NextOrder[i]), optional(b.NextOrder[j])), cmp.Compare(folders[a.FolderID].rank, folders[c.FolderID].rank), cmp.Compare(a.SortKey, c.SortKey), cmp.Compare(i, j))
	})
	return View{summaries, next}, nil
}

// Drain external nodes first so only actual dependencies constrain folder order.
func (b Board) FolderOpenTasks(folder string) []string {
	ids := []string{}
	edges := []Edge{}
	for id, t := range b.Tasks {
		if !t.Closed() {
			ids = append(ids, id)
		}
	}
	for _, e := range b.Edges {
		if !b.Tasks[e.BeforeID].Closed() && !b.Tasks[e.AfterID].Closed() {
			edges = append(edges, e)
		}
	}
	g := index(ids, edges)
	compare := func(i, j string) int {
		a, c := b.Tasks[i], b.Tasks[j]
		var primary int
		switch b.Folders[folder].SortMode {
		case "due":
			primary = cmp.Compare(optional(deadline(a)), optional(deadline(c)))
		case "start":
			primary = cmp.Compare(optional(a.StartDate), optional(c.StartDate))
		case "created":
			primary = cmp.Compare(a.CreatedAt, c.CreatedAt)
		default:
			primary = cmp.Compare(a.SortKey, c.SortKey)
		}
		return cmp.Or(primary, cmp.Compare(i, j))
	}
	degree := map[string]int{}
	var external, ready []string
	enqueue := func(id string) {
		if b.Tasks[id].FolderID == folder {
			ready = append(ready, id)
		} else {
			external = append(external, id)
		}
	}
	for _, id := range ids {
		degree[id] = len(g.in[id])
		if degree[id] == 0 {
			enqueue(id)
		}
	}
	result := []string{}
	for len(external)+len(ready) > 0 {
		var id string
		if len(external) > 0 {
			id = external[0]
			external = external[1:]
		} else {
			id = slices.MinFunc(ready, compare)
			idx := slices.Index(ready, id)
			ready = slices.Delete(ready, idx, idx+1)
			result = append(result, id)
		}
		for _, v := range g.out[id] {
			degree[v]--
			if degree[v] == 0 {
				enqueue(v)
			}
		}
	}
	return result
}
