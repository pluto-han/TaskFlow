ALTER TABLE users ADD COLUMN handle text UNIQUE
    CHECK (handle ~ '^[a-z0-9][a-z0-9_-]{2,31}$');

-- Keep legacy registration and direct inserts on the same allocation path.
CREATE FUNCTION allocate_user_handle() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    base text;
    suffix text;
    attempt integer := 0;
BEGIN
    IF NEW.handle IS NOT NULL THEN RETURN NEW; END IF;
    base := left(ltrim(regexp_replace(split_part(NEW.email,'@',1),'[^a-z0-9_-]','','g'),'_-'),32);
    IF length(base) < 3 THEN base := 'user_' || base; END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended('handle:' || base,0));
    NEW.handle := base;
    WHILE EXISTS (SELECT FROM users WHERE handle=NEW.handle) LOOP
        attempt := attempt + 1;
        suffix := '_' || attempt;
        NEW.handle := left(base,32-length(suffix)) || suffix;
    END LOOP;
    RETURN NEW;
END $$;
CREATE TRIGGER generate_handle BEFORE INSERT OR UPDATE OF handle ON users
    FOR EACH ROW EXECUTE FUNCTION allocate_user_handle();
DO $$
DECLARE uid uuid;
BEGIN
    FOR uid IN SELECT id FROM users ORDER BY created_at,id LOOP
        UPDATE users SET handle=NULL WHERE id=uid;
    END LOOP;
END $$;
ALTER TABLE users ALTER COLUMN handle SET NOT NULL;

CREATE TABLE folder_members (
    folder_id uuid REFERENCES folders ON DELETE CASCADE,
    user_id uuid REFERENCES users ON DELETE CASCADE,
    role text NOT NULL CHECK (role IN ('editor','viewer')),
    added_by uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    joined_at bigint NOT NULL,
    PRIMARY KEY (folder_id,user_id)
);
CREATE INDEX folder_member_lookup ON folder_members(user_id,folder_id);
CREATE TABLE folder_invitations (
    id uuid PRIMARY KEY,
    folder_id uuid NOT NULL REFERENCES folders ON DELETE CASCADE,
    inviter_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    token_hash bytea UNIQUE NOT NULL CHECK (octet_length(token_hash)=32),
    role text NOT NULL CHECK (role IN ('editor','viewer')),
    max_uses integer CHECK (max_uses>0),
    use_count integer NOT NULL DEFAULT 0 CHECK (use_count>=0),
    expires_at bigint NOT NULL,
    revoked_at bigint,
    created_at bigint NOT NULL
);
CREATE UNIQUE INDEX current_folder_invitation ON folder_invitations(folder_id) WHERE revoked_at IS NULL;
CREATE TABLE task_assignees (
    task_id uuid REFERENCES workspace_tasks ON DELETE CASCADE,
    user_id uuid REFERENCES users ON DELETE CASCADE,
    assigned_at bigint NOT NULL,
    PRIMARY KEY (task_id,user_id)
);
CREATE INDEX task_assignee_lookup ON task_assignees(user_id,task_id);
ALTER TABLE next_order DROP CONSTRAINT next_order_owner_id_task_id_fkey;
ALTER TABLE next_order RENAME COLUMN owner_id TO user_id;
ALTER TABLE next_order ADD FOREIGN KEY (user_id) REFERENCES users ON DELETE CASCADE,
    ADD FOREIGN KEY (task_id) REFERENCES workspace_tasks ON DELETE CASCADE;
