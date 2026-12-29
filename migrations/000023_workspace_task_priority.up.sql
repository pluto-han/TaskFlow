ALTER TABLE workspace_tasks
    ADD COLUMN priority TEXT NOT NULL DEFAULT '' CHECK (priority IN ('', 'low', 'medium', 'high'));
