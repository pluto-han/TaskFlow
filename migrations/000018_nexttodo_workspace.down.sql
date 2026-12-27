DROP TABLE api_tokens, user_prefs, next_order, deliveries, mutations,
    workspace_sync_clock, task_dependencies, workspace_tasks, folders;
ALTER TABLE users DROP COLUMN pruned_seq, DROP COLUMN next_task_number, DROP COLUMN display_name;
