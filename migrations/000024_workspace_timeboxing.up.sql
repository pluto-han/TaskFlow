ALTER TABLE workspace_tasks
  ADD COLUMN estimate_min INTEGER CHECK (estimate_min IS NULL OR (estimate_min > 0 AND estimate_min <= 1440)),
  ADD COLUMN scheduled_date TEXT NOT NULL DEFAULT '',
  ADD COLUMN scheduled_start_min INTEGER CHECK (scheduled_start_min IS NULL OR (scheduled_start_min >= 0 AND scheduled_start_min < 1440)),
  ADD COLUMN scheduled_duration_min INTEGER CHECK (scheduled_duration_min IS NULL OR (scheduled_duration_min > 0 AND scheduled_duration_min <= 1440));
