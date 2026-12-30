DROP TABLE IF EXISTS morning_digest_runs;
DROP TABLE IF EXISTS workspace_notification_outbox;
DROP TABLE IF EXISTS telegram_updates;
DROP TABLE IF EXISTS telegram_bindings;
ALTER TABLE discord_bindings DROP COLUMN IF EXISTS enabled;
ALTER TABLE workspace_tasks DROP COLUMN IF EXISTS reminder;
