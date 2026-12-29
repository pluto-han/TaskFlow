ALTER TABLE workspace_tasks
    DROP COLUMN scheduled_duration_min,
    DROP COLUMN scheduled_start_min,
    DROP COLUMN scheduled_date,
    DROP COLUMN estimate_min;
