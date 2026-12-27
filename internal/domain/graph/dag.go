package domaingraph

import "slices"

type Edge struct{ BeforeID, AfterID string }

type graph struct {
	out, in map[string][]string
}

func index(ids []string, edges []Edge) graph {
	g := graph{map[string][]string{}, map[string][]string{}}
	for _, id := range ids {
		g.in[id] = nil
	}
	seen := map[Edge]bool{}
	for _, e := range edges {
		if seen[e] {
			continue
		}
		seen[e] = true
		a, b := e.BeforeID, e.AfterID
		if _, ok := g.in[a]; !ok {
			g.in[a] = nil
		}
		g.out[a] = append(g.out[a], b)
		g.in[b] = append(g.in[b], a)
	}
	for _, children := range g.out {
		slices.Sort(children)
	}
	return g
}

func (g graph) topo() []string {
	degree := map[string]int{}
	var order []string
	for id, parents := range g.in {
		degree[id] = len(parents)
		if len(parents) == 0 {
			order = append(order, id)
		}
	}
	slices.Sort(order)
	for i := 0; i < len(order); i++ {
		for _, v := range g.out[order[i]] {
			degree[v]--
			if degree[v] == 0 {
				order = append(order, v)
			}
		}
	}
	return order
}

func Acyclic(edges []Edge) bool {
	g := index(nil, edges)
	return len(g.topo()) == len(g.in)
}

func FindPath(edges []Edge, from, to string) []string { return index(nil, edges).path(from, to, false) }

func (g graph) path(from, to string, skipDirect bool) []string {
	q := []string{from}
	prev := map[string]string{from: from}
	for len(q) > 0 {
		u := q[0]
		q = q[1:]
		if u == to {
			path := []string{u}
			for u != from {
				u = prev[u]
				path = append(path, u)
			}
			slices.Reverse(path)
			return path
		}
		for _, v := range g.out[u] {
			if _, seen := prev[v]; seen || skipDirect && u == from && v == to {
				continue
			}
			prev[v] = u
			q = append(q, v)
		}
	}
	return nil
}

func TransitiveReduction(edges []Edge) []Edge {
	g := index(nil, edges)
	var result []Edge
	for _, u := range g.topo() {
		for _, v := range g.out[u] {
			if g.path(u, v, true) == nil {
				result = append(result, Edge{u, v})
			}
		}
	}
	return result
}
