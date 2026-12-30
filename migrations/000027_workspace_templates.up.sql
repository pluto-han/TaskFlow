CREATE TABLE workspace_templates (
    id UUID NOT NULL,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL CHECK (btrim(name) <> ''),
    icon TEXT NOT NULL DEFAULT '',
    color TEXT NOT NULL DEFAULT '',
    anchor_mode TEXT NOT NULL CHECK (anchor_mode IN ('start', 'end', 'none')),
    tasks_json JSONB NOT NULL CHECK (jsonb_typeof(tasks_json) = 'array'),
    edges_json JSONB NOT NULL CHECK (jsonb_typeof(edges_json) = 'array'),
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL,
    PRIMARY KEY (user_id, id)
);
