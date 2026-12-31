package applicationagenttools

import (
	"bytes"
	"context"
	"encoding/json"

	app "github.com/pluto-han/taskflow/internal/application/workspace"
)

const (
	KindRead        = "read"
	KindWrite       = "write"
	KindDestructive = "destructive"
)

type ToolMeta struct {
	Name, Description, Kind string
	InputSchema             map[string]any
}

type Reply struct {
	Text string
	Data any
	Seq  *int64
}

type ToolError struct {
	Code, Message string
	Status        int
	CyclePath     []string
}

func (e *ToolError) Error() string { return e.Message }

func invalid(message string) error {
	return &ToolError{Code: "INVALID_ARGUMENT", Message: message, Status: 400}
}
func missing(entity string) error {
	return &ToolError{Code: "NOT_FOUND", Message: entity + " not found", Status: 404}
}
func conflict(message string) error {
	return &ToolError{Code: "CONFLICT", Message: message, Status: 409}
}

type object = map[string]any
type handler func(context.Context, string, string, object) (Reply, error)

type Executor struct {
	service  *app.Service
	handlers map[string]handler
}

func New(service *app.Service) *Executor {
	e := &Executor{service: service}
	e.handlers = map[string]handler{
		"tree":       e.read(tree),
		"next":       e.read(next),
		"list":       e.read(list),
		"show":       e.read(show),
		"search":     e.read(search),
		"graph":      e.read(graph),
		"dep_add":    e.write(dependencies(true)),
		"dep_remove": e.write(dependencies(false)),
		"undo":       e.undo,
		"apply":      e.apply,
		"log":        e.log,
		"mkdir":      e.write(mkdir),
		"add":        e.write(addTask),
		"edit":       e.write(editTask),
	}
	for _, name := range []string{"done", "drop", "reopen", "pause", "resume", "delete"} {
		e.handlers[name] = e.lifecycle(name)
	}
	return e
}

// Construct fresh schemas so discovery clients can annotate them independently.
func (e *Executor) Tools() []ToolMeta {
	var tools []ToolMeta
	add := func(name, description, kind string, properties object, required ...string) {
		if kind != KindRead {
			properties["request_id"] = object{"type": "string", "format": "uuid"}
		}
		schema := object{"type": "object", "properties": properties}
		if len(required) > 0 {
			schema["required"] = required
		}
		tools = append(tools, ToolMeta{name, description, kind, schema})
	}
	str := func() object { return object{"type": "string"} }
	flag := func() object { return object{"type": "boolean"} }
	ref := func() object {
		return object{"type": []string{"string", "integer"}, "description": "Task #N, @owner#N, number or UUID"}
	}
	limit := func(def, max int) object {
		return object{"type": "integer", "minimum": 1, "maximum": max, "default": def}
	}
	add("tree", "Show folders and recursive open and ready counts.", KindRead, object{})
	add("next", "List ready tasks in priority order within a subtree.", KindRead, object{"folder": str(), "limit": limit(50, 500)})
	add("list", "List child folders and tasks in one folder.", KindRead, object{"folder": str(), "include_closed": flag(), "limit": limit(50, 500)})
	add("show", "Inspect a task and its direct dependencies.", KindRead, object{"task": ref()}, "task")
	add("search", "Match all words in task or folder text.", KindRead, object{"query": str(), "include_closed": flag(), "limit": limit(50, 500)}, "query")
	add("graph", "Show dependencies in a subtree and across its boundary.", KindRead, object{"folder": str(), "format": object{"enum": []string{"text", "mermaid"}}, "include_closed": flag()})
	add("log", "List recent changes and their actors.", KindRead, object{"limit": limit(20, 100)})
	add("mkdir", "Create a folder by absolute path or @owner/path.", KindWrite, object{"path": str(), "description": str()}, "path")
	fields := func() object {
		date := func() object { return object{"type": []string{"string", "null"}} }
		nullableInt := func(min, max int) object {
			return object{"type": []string{"integer", "null"}, "minimum": min, "maximum": max}
		}
		return object{
			"title":                  str(),
			"description":            str(),
			"folder":                 str(),
			"start_date":             date(),
			"due_from":               date(),
			"due":                    date(),
			"priority":               object{"type": []string{"string", "null"}, "enum": []any{"low", "medium", "high", "", nil}},
			"estimate_min":           nullableInt(1, 1440),
			"scheduled_date":         date(),
			"scheduled_start_min":    nullableInt(0, 1439),
			"scheduled_duration_min": nullableInt(1, 1440),
			"block_note":             object{"type": []string{"string", "null"}},
			"reminder": object{
				"type":                 []string{"object", "null"},
				"properties":           object{"lead_minutes": nullableInt(0, 40320)},
				"additionalProperties": false,
			},
		}
	}
	create := fields()
	for _, key := range []string{"before", "after"} {
		create[key] = object{"oneOf": []object{ref(), {"type": "array", "items": ref()}}}
	}
	add("add", "Create a task, optionally before or after other tasks.", KindWrite, create, "title")
	edit := fields()
	edit["task"], edit["replace"], edit["append"] = ref(), object{"type": "object", "properties": object{"old": object{"type": "string", "minLength": 1}, "new": str()}, "required": []string{"old", "new"}}, str()
	add("edit", "Update task fields, replace unique text or append text.", KindWrite, edit, "task")
	targets := func(name, description, kind string, folders bool) {
		props := object{"task": ref(), "tasks": object{"type": "array", "items": ref(), "minItems": 1}}
		keys := []string{"task", "tasks"}
		if folders {
			props["folder"], props["folders"] = str(), object{"type": "array", "items": str(), "minItems": 1}
			keys = append(keys, "folder", "folders")
		}
		if name == "drop" {
			props["with_after"] = flag()
		}
		add(name, description, kind, props)
		var choices []object
		for _, key := range keys {
			choices = append(choices, object{"required": []string{key}})
		}
		tools[len(tools)-1].InputSchema["anyOf"] = choices
	}
	targets("done", "Complete tasks and report unlocked tasks.", KindWrite, false)
	targets("drop", "Drop tasks and optionally their open dependents.", KindWrite, false)
	targets("reopen", "Reopen closed tasks.", KindWrite, false)
	targets("pause", "Pause tasks or archive folders.", KindWrite, true)
	targets("resume", "Resume tasks or unarchive folders.", KindWrite, true)
	add("dep_add", "Add a dependency or ordered task chain.", KindWrite, object{"before": ref(), "after": ref(), "tasks": object{"type": "array", "items": ref(), "minItems": 2}})
	tools[len(tools)-1].InputSchema["oneOf"] = []object{
		{"required": []string{"before", "after"}, "not": object{"required": []string{"tasks"}}},
		{"required": []string{"tasks"}, "not": object{"anyOf": []object{{"required": []string{"before"}}, {"required": []string{"after"}}}}},
	}
	add("dep_remove", "Remove a dependency.", KindWrite, object{"before": ref(), "after": ref()}, "before", "after")
	items := func(properties object, required ...string) object {
		return object{"type": "array", "items": object{"type": "object", "properties": properties, "required": required}}
	}
	planRef := func() object {
		r := ref()
		r["description"] = "Local task ref, #N, @owner#N, number or UUID"
		return r
	}
	task := fields()
	task["ref"] = object{"type": "string", "minLength": 1}
	for _, key := range []string{"before", "after"} {
		task[key] = object{"type": "array", "items": planRef()}
	}
	folder := object{"path": str(), "description": str(), "icon": str(), "color": str(), "sort_mode": object{"enum": []string{"manual", "due", "start", "created"}}}
	add("apply", "Preview or atomically create a plan. Preview numbers are provisional. Split large plans into batches.", KindWrite, object{
		"folders": items(folder, "path"),
		"tasks":   items(task, "title"),
		"edges":   items(object{"before": planRef(), "after": planRef()}, "before", "after"),
		"dry_run": flag(),
	})
	add("undo", "Undo a mutation by sequence number.", KindWrite, object{"seq": object{"type": "integer", "minimum": 1}}, "seq")
	targets("delete", "Delete tasks or entire folder subtrees. Undoable via undo.", KindDestructive, true)
	return tools
}

func (e *Executor) Lookup(name string) (ToolMeta, bool) {
	for _, tool := range e.Tools() {
		if tool.Name == name {
			return tool, true
		}
	}
	return ToolMeta{}, false
}

func (e *Executor) Call(ctx context.Context, user, actor, name string, rawArgs json.RawMessage) (Reply, error) {
	if _, ok := e.Lookup(name); !ok {
		return Reply{}, missing("tool")
	}
	args := object{}
	if raw := bytes.TrimSpace(rawArgs); len(raw) > 0 && !bytes.Equal(raw, []byte("null")) {
		dec := json.NewDecoder(bytes.NewReader(raw))
		dec.UseNumber()
		if !json.Valid(raw) || dec.Decode(&args) != nil {
			return Reply{}, invalid("arguments must be a JSON object")
		}
	}
	if h := e.handlers[name]; h != nil && e.service != nil {
		return h(ctx, user, actor, args)
	}
	return Reply{}, &ToolError{Code: "NOT_IMPLEMENTED", Message: name + " is not implemented", Status: 501}
}
