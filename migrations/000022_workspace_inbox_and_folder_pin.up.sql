-- 000018 already permits NULL for Inbox tasks and cascades explicit folder deletes.
ALTER TABLE folders ADD COLUMN pinned BOOLEAN NOT NULL DEFAULT FALSE;
