package graph_test

import (
	"slices"
	"testing"

	g "github.com/pluto-han/taskflow/internal/domain/graph"
)

func TestGraph(t *testing.T) {
	ab := g.Edge{BeforeID: "A", AfterID: "B"}
	bc := g.Edge{BeforeID: "B", AfterID: "C"}
	edges := []g.Edge{ab, bc, ab, {BeforeID: "A", AfterID: "C"}}
	if !g.Acyclic(edges) || g.Acyclic([]g.Edge{{BeforeID: "A", AfterID: "A"}}) || g.Acyclic(append(edges, g.Edge{BeforeID: "C", AfterID: "A"})) {
		t.Fatal("cycle detection")
	}
	if !slices.Equal(g.TransitiveReduction(edges), []g.Edge{ab, bc}) || len(g.FindPath(edges, "A", "C")) != 2 {
		t.Fatal("display reduction")
	}
}

func TestInterpolation(t *testing.T) {
	for _, s := range []string{"", "a", "a00", "a!", "A00000000000000000000000000"} {
		if g.ValidateSortKey(s) == nil {
			t.Fatal(s)
		}
	}
	a, b := "a0", "a1"
	for range 200 {
		m, err := g.SortKeyBetween(a, b)
		if err != nil || m <= a || m >= b || g.ValidateSortKey(m) != nil {
			t.Fatal(a, m, b, err)
		}
		b = m
	}
}

func TestSortKeyBounds(t *testing.T) {
	a, err := g.SortKeyBefore("a0")
	if err != nil || a != "Zz" {
		t.Fatal(a, err)
	}
	b, err := g.SortKeyAfter(a)
	if err != nil || b != "a0" {
		t.Fatal(b, err)
	}
	for _, bounds := range [][2]string{{"a0", "a0"}, {"a1", "a0"}, {"a00", "a1"}} {
		if _, err := g.SortKeyBetween(bounds[0], bounds[1]); err == nil {
			t.Fatal(bounds)
		}
	}
	high := "a1"
	for !g.NeedsRebalance(high) {
		high, err = g.SortKeyBetween("a0", high)
		if err != nil {
			t.Fatal(err)
		}
	}
	if len(high) > g.MaxSortKeyLength {
		t.Fatal(high)
	}
}
