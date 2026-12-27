ALTER TABLE users
    ADD COLUMN display_name TEXT NOT NULL DEFAULT '',
    ADD COLUMN next_task_number BIGINT NOT NULL DEFAULT 1,
    ADD COLUMN pruned_seq BIGINT NOT NULL DEFAULT 0;

CREATE TABLE folders (
    id UUID PRIMARY KEY,
    owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    parent_id UUID,
    name TEXT NOT NULL CHECK (btrim(name) <> '' AND position('/' in name) = 0),
    color TEXT NOT NULL DEFAULT '',
    icon TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    sort_mode TEXT NOT NULL DEFAULT 'manual' CHECK (sort_mode IN ('manual','due','start','created')),
    sort_key TEXT COLLATE "C" NOT NULL,
    archived BOOLEAN NOT NULL DEFAULT FALSE,
    hidden_from_next BOOLEAN NOT NULL DEFAULT FALSE,
    version BIGINT NOT NULL DEFAULT 1,
    UNIQUE (owner_id, id),
    UNIQUE NULLS NOT DISTINCT (owner_id, parent_id, name) DEFERRABLE INITIALLY DEFERRED,
    FOREIGN KEY (owner_id, parent_id) REFERENCES folders(owner_id, id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE workspace_tasks (
    id UUID PRIMARY KEY,
    owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    folder_id UUID,
    number BIGINT NOT NULL,
    title TEXT NOT NULL CHECK (btrim(title) <> ''),
    description TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','done','dropped')),
    paused BOOLEAN NOT NULL DEFAULT FALSE,
    archived BOOLEAN NOT NULL DEFAULT FALSE,
    start_date TEXT NOT NULL DEFAULT '',
    due_from TEXT NOT NULL DEFAULT '',
    due TEXT NOT NULL DEFAULT '',
    created_at BIGINT NOT NULL,
    sort_key TEXT COLLATE "C" NOT NULL,
    version BIGINT NOT NULL DEFAULT 1,
    UNIQUE (owner_id, number),
    UNIQUE (owner_id, id),
    FOREIGN KEY (owner_id, folder_id) REFERENCES folders(owner_id, id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE task_dependencies (
    owner_id UUID NOT NULL,
    before_id UUID NOT NULL,
    after_id UUID NOT NULL,
    PRIMARY KEY (before_id, after_id),
    CHECK (before_id <> after_id),
    FOREIGN KEY (owner_id, before_id) REFERENCES workspace_tasks(owner_id, id) ON DELETE CASCADE,
    FOREIGN KEY (owner_id, after_id) REFERENCES workspace_tasks(owner_id, id) ON DELETE CASCADE
);
CREATE INDEX task_dependencies_reverse ON task_dependencies(after_id);
CREATE INDEX task_dependencies_owner ON task_dependencies(owner_id);

CREATE TABLE workspace_sync_clock (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    seq BIGINT NOT NULL DEFAULT 0
);
INSERT INTO workspace_sync_clock (id, seq) VALUES (1, 0);

CREATE TABLE mutations (
    seq BIGINT PRIMARY KEY,
    id UUID NOT NULL,
    owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    UNIQUE (owner_id, id),
    request_hash BYTEA NOT NULL,
    undo_of_seq BIGINT REFERENCES mutations(seq),
    ops JSONB,
    effects JSONB,
    created_at BIGINT NOT NULL
);
CREATE INDEX mutations_history ON mutations(owner_id, seq DESC);
CREATE INDEX mutations_expiry ON mutations(owner_id, created_at) WHERE ops IS NOT NULL;

CREATE TABLE deliveries (
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    seq BIGINT NOT NULL REFERENCES mutations(seq) ON DELETE CASCADE,
    effects JSONB NOT NULL,
    PRIMARY KEY (user_id, seq)
);

CREATE TABLE next_order (
    owner_id UUID NOT NULL,
    task_id UUID NOT NULL,
    sort_key TEXT COLLATE "C" NOT NULL,
    PRIMARY KEY (owner_id, task_id),
    FOREIGN KEY (owner_id, task_id) REFERENCES workspace_tasks(owner_id, id) ON DELETE CASCADE
);

CREATE TABLE user_prefs (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    timezone TEXT NOT NULL DEFAULT 'UTC',
    prefs JSONB NOT NULL DEFAULT '{}',
    updated_at BIGINT NOT NULL
);

CREATE TABLE api_tokens (
    id UUID PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    scope TEXT NOT NULL CHECK (scope IN ('read','write')),
    secret_hash BYTEA UNIQUE NOT NULL,
    created_at BIGINT NOT NULL,
    last_used_at BIGINT,
    revoked_at BIGINT,
    expires_at BIGINT
);
CREATE INDEX api_tokens_user ON api_tokens(user_id);
