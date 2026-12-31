package applicationagenttools

import (
	"encoding/json"
	"fmt"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	app "github.com/pluto-han/taskflow/internal/application/workspace"
	g "github.com/pluto-han/taskflow/internal/domain/graph"
	w "github.com/pluto-han/taskflow/internal/domain/workspace"
)

var qualifiedRef = regexp.MustCompile(`^@([a-z0-9][a-z0-9_-]{2,31})(#[0-9]+|/.+)$`)

func referenceOwner(b g.Board, folder string) string {
	sh := b.Shares[folder]
	if sh.Role == "owner" {
		return ""
	}
	return sh.OwnerHandle
}
func splitPath(raw string) (string, string) {
	if m := qualifiedRef.FindStringSubmatch(raw); m != nil && strings.HasPrefix(m[2], "/") {
		return m[1], m[2]
	}
	return "", raw
}

func ResolveTaskRef(board g.Board, raw any) (string, error) {
	var digits, owner string
	switch v := raw.(type) {
	case string:
		if w.ValidID(v) {
			if _, ok := board.Tasks[v]; !ok {
				return "", missing("task")
			}
			return v, nil
		}
		if m := qualifiedRef.FindStringSubmatch(v); m != nil {
			owner, v = m[1], m[2]
		}
		digits = strings.TrimPrefix(v, "#")
	case json.Number:
		digits = v.String()
	case float64:
		if v >= 1<<53 {
			return "", invalid("unsafe numeric task reference")
		}
		digits = strconv.FormatFloat(v, 'f', -1, 64)
	case int, int64:
		digits = fmt.Sprint(v)
	}
	n, err := strconv.ParseInt(digits, 10, 64)
	if err != nil || n <= 0 || digits != strconv.FormatInt(n, 10) {
		return "", invalid("expected a positive task number, #N or UUID")
	}
	found := ""
	for id, t := range board.Tasks {
		if t.Number == n && referenceOwner(board, t.FolderID) == owner {
			if found != "" {
				return "", conflict("ambiguous task number")
			}
			found = id
		}
	}
	if found == "" {
		return "", missing("task")
	}
	return found, nil
}

func ParseFolderPath(raw string) ([]string, error) {
	if raw == "/" {
		return []string{}, nil
	}
	if !strings.HasPrefix(raw, "/") {
		return nil, invalid("expected an absolute folder path")
	}
	parts := strings.Split(raw[1:], "/")
	for _, p := range parts {
		if strings.TrimSpace(p) == "" || p == "." || p == ".." {
			return nil, invalid("invalid folder path segment")
		}
	}
	return parts, nil
}

func ResolveFolderRef(board g.Board, raw string) (string, error) {
	if raw == "" {
		return "", nil
	}
	if w.ValidID(raw) {
		if _, ok := board.Folders[raw]; !ok {
			return "", missing("folder")
		}
		return raw, nil
	}
	owner, path := splitPath(raw)
	parts, err := ParseFolderPath(path)
	if err != nil {
		return "", err
	}
	parent := ""
	for _, name := range parts {
		found := ""
		for id, f := range board.Folders {
			if f.ParentID == parent && f.Name == name && referenceOwner(board, id) == owner {
				if found != "" {
					return "", conflict("ambiguous folder path")
				}
				found = id
			}
		}
		if found == "" {
			return "", missing("folder")
		}
		parent = found
	}
	return parent, nil
}

func FolderPath(board g.Board, id string) string {
	owner := referenceOwner(board, id)
	var names []string
	for id != "" {
		f := board.Folders[id]
		names = append(names, f.Name)
		id = f.ParentID
	}
	slices.Reverse(names)
	prefix := ""
	if owner != "" {
		prefix = "@" + owner
	}
	return prefix + "/" + strings.Join(names, "/")
}

func SubtreeFolderIDs(board g.Board, root string) map[string]bool {
	ids := map[string]bool{root: true}
	children := map[string][]string{}
	for id, f := range board.Folders {
		if root == "" {
			ids[id] = true
		} else {
			children[f.ParentID] = append(children[f.ParentID], id)
		}
	}
	queue := []string{root}
	for i := 0; i < len(queue); i++ {
		for _, id := range children[queue[i]] {
			ids[id] = true
			queue = append(queue, id)
		}
	}
	return ids
}

func NormalizeDate(raw string, allowTime bool) (string, error) {
	layout := time.DateOnly
	if allowTime && len(raw) > 10 {
		layout += "T15:04"
		raw = strings.Replace(raw, " ", "T", 1)
	}
	if _, err := time.Parse(layout, raw); err != nil || len(raw) != len(layout) {
		return "", invalid("invalid date or time")
	}
	return raw, nil
}

func ParseLimit(raw *int, def, max int) (int, error) {
	if raw == nil {
		return def, nil
	}
	if *raw < 1 || *raw > max {
		return 0, invalid(fmt.Sprintf("limit must be between 1 and %d", max))
	}
	return *raw, nil
}

func NormalizeRequestID(raw string) (string, error) {
	if raw == "" {
		return app.NewID(), nil
	}
	if !w.ValidID(raw) {
		return "", invalid("request_id must be a lowercase UUID")
	}
	return raw, nil
}
