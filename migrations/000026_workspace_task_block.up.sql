ALTER TABLE workspace_tasks
    ADD COLUMN block_note TEXT NOT NULL DEFAULT '',
    ADD COLUMN blocked_at BIGINT NOT NULL DEFAULT 0 CHECK (blocked_at >= 0);
