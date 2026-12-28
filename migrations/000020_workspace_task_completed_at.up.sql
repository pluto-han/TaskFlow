ALTER TABLE workspace_tasks
    ADD COLUMN completed_at BIGINT NOT NULL DEFAULT 0 CHECK (completed_at >= 0);

UPDATE workspace_tasks AS t
SET completed_at = src.completed_at
FROM (
    SELECT DISTINCT ON (wt.owner_id, wt.id)
        wt.owner_id,
        wt.id AS task_id,
        m.created_at AS completed_at
    FROM mutations AS m
    CROSS JOIN LATERAL jsonb_each(m.effects->'After'->'Tasks') AS e(key, val)
    JOIN workspace_tasks AS wt
      ON wt.owner_id = m.owner_id
     AND wt.id::text = e.key
    WHERE m.effects IS NOT NULL
      AND jsonb_typeof(m.effects->'After'->'Tasks') = 'object'
      AND wt.status IN ('done', 'dropped')
      AND e.val->>'Status' = wt.status
      AND coalesce(m.effects->'Before'->'Tasks'->e.key->>'Status', '') <> wt.status
    ORDER BY wt.owner_id, wt.id, m.seq DESC
) AS src
WHERE t.owner_id = src.owner_id
  AND t.id = src.task_id;
