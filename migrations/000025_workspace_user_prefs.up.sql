-- 000018 already reserved prefs. Preserve existing values on upgrade.
ALTER TABLE user_prefs
    ADD COLUMN IF NOT EXISTS prefs JSONB NOT NULL DEFAULT '{}'::jsonb,
    ADD COLUMN prefs_version BIGINT NOT NULL DEFAULT 0;
