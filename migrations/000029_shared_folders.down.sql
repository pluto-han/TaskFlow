DELETE FROM next_order n USING workspace_tasks t WHERE t.id=n.task_id AND n.user_id<>t.owner_id;
ALTER TABLE next_order DROP CONSTRAINT next_order_user_id_fkey, DROP CONSTRAINT next_order_task_id_fkey;
ALTER TABLE next_order RENAME COLUMN user_id TO owner_id;
ALTER TABLE next_order ADD FOREIGN KEY (owner_id,task_id) REFERENCES workspace_tasks(owner_id,id) ON DELETE CASCADE;
DROP TABLE task_assignees, folder_invitations, folder_members;
DROP TRIGGER generate_handle ON users;
DROP FUNCTION allocate_user_handle();
ALTER TABLE users DROP COLUMN handle;
