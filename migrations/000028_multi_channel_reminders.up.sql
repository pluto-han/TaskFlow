ALTER TABLE workspace_tasks ADD COLUMN IF NOT EXISTS reminder JSONB;
ALTER TABLE discord_bindings ADD COLUMN IF NOT EXISTS enabled BOOLEAN NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS telegram_bindings (
    owner_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    version BIGINT NOT NULL DEFAULT 1 CHECK(version > 0),
    enabled BOOLEAN NOT NULL DEFAULT true,
    chat_id TEXT CHECK(chat_id ~ '^-?[1-9][0-9]{0,19}$'),
    username TEXT,
    first_name TEXT,
    bound_at TIMESTAMPTZ,
    code_hash BYTEA UNIQUE CHECK(octet_length(code_hash)=32),
    code_expires_at TIMESTAMPTZ,
    rate_started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    rate_count INTEGER NOT NULL DEFAULT 0 CHECK(rate_count BETWEEN 0 AND 3),
    CHECK ((code_hash IS NULL) = (code_expires_at IS NULL)),
    CHECK ((chat_id IS NULL) = (bound_at IS NULL))
);
CREATE TABLE IF NOT EXISTS telegram_updates (
    update_id BIGINT PRIMARY KEY,
    owner_id UUID NOT NULL REFERENCES telegram_bindings(owner_id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS workspace_notification_outbox (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    channel TEXT NOT NULL DEFAULT 'discord' CHECK(channel IN ('discord','telegram')),
    task_id UUID,
    scheduled_due TEXT NOT NULL DEFAULT '',
    fire_at TIMESTAMPTZ NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','retrying','leased','sent','failed','expired','canceled')),
    attempts INTEGER NOT NULL DEFAULT 0,
    next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL,
    lease_token UUID,
    lease_until TIMESTAMPTZ,
    last_error TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS workspace_notification_pending_idx
    ON workspace_notification_outbox(owner_id, channel, status) WHERE status IN ('pending','retrying','leased');
CREATE INDEX IF NOT EXISTS workspace_notification_due_idx
    ON workspace_notification_outbox(next_attempt_at) WHERE status IN ('pending','retrying','leased');
CREATE TABLE IF NOT EXISTS morning_digest_runs (
    owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    local_date TEXT NOT NULL,
    channel TEXT NOT NULL CHECK(channel IN ('discord','telegram')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (owner_id, local_date, channel)
);
