package agent_test

import (
	a "github.com/pluto-han/taskflow/internal/application/agenttools"
	g "github.com/pluto-han/taskflow/internal/domain/graph"
	"testing"
)

func TestResolveCrossOwner(t *testing.T) {
	sh := g.Share{OwnerHandle: "alex", Role: "editor"}
	b := g.Board{Folders: map[string]g.Folder{"own": {Name: "Ship"}, "shared": {Name: "Ship"}, "child": {Name: "Docs", ParentID: "shared"}}, Shares: map[string]g.Share{"shared": sh, "child": sh}, Tasks: map[string]g.Task{"a": {Number: 12, FolderID: "own"}, "b": {Number: 12, FolderID: "child"}}}
	for raw, want := range map[string]string{"12": "a", "#12": "a", "@alex#12": "b"} {
		if id, err := a.ResolveTaskRef(b, raw); err != nil || id != want {
			t.Fatal(raw, id, err)
		}
	}
	for _, raw := range []string{"@alex#13", "@other#12", "@ALEX#12", "@ab#12", "@alex#012"} {
		if _, err := a.ResolveTaskRef(b, raw); err == nil {
			t.Fatal(raw)
		}
	}
	for raw, want := range map[string]string{"/Ship": "own", "@alex/Ship/Docs": "child"} {
		if id, err := a.ResolveFolderRef(b, raw); err != nil || id != want || a.FolderPath(b, id) != raw {
			t.Fatal(raw, id, err)
		}
	}
	if _, err := a.ResolveFolderRef(b, "/Ship/Docs"); err == nil {
		t.Fatal("unqualified path crossed owners")
	}
}
