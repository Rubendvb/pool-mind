-- ============================================================
-- 021 — Tasks per pool
--
-- 1. tasks.pool_id (nullable). A task with a pool belongs to that pool: every
--    member reads it, write members create/edit/complete/delete it. A task
--    without a pool stays personal (only its creator), shown in every pool.
-- 2. Policies rewritten on top of can_read_pool / can_write_pool (017).
--    INSERT checks the creator; UPDATE can move a task between "no pool" and a
--    pool the caller writes to, never into someone else's personal list.
-- 3. user_id is fixed after insert (UPDATE granted per column).
-- 4. Backfill without guessing: 'piscina' tasks of users who own exactly one
--    pool go to it. Everything else stays personal (no pool) and can be moved
--    in the app.
-- ============================================================

ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS pool_id uuid REFERENCES public.pools(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS tasks_pool_next_due_idx ON public.tasks (pool_id, next_due);

DROP POLICY IF EXISTS "tasks_own"        ON public.tasks;
DROP POLICY IF EXISTS "tasks_insert_own" ON public.tasks;
DROP POLICY IF EXISTS "tasks_update_own" ON public.tasks;
DROP POLICY IF EXISTS "tasks_delete_own" ON public.tasks;

CREATE POLICY "tasks_select" ON public.tasks
  FOR SELECT USING (
    CASE WHEN pool_id IS NULL THEN auth.uid() = user_id ELSE public.can_read_pool(pool_id) END
  );

CREATE POLICY "tasks_insert" ON public.tasks
  FOR INSERT WITH CHECK (
    auth.uid() = user_id AND (pool_id IS NULL OR public.can_write_pool(pool_id))
  );

CREATE POLICY "tasks_update" ON public.tasks
  FOR UPDATE
  USING (
    CASE WHEN pool_id IS NULL THEN auth.uid() = user_id ELSE public.can_write_pool(pool_id) END
  )
  WITH CHECK (
    CASE WHEN pool_id IS NULL THEN auth.uid() = user_id ELSE public.can_write_pool(pool_id) END
  );

CREATE POLICY "tasks_delete" ON public.tasks
  FOR DELETE USING (
    CASE WHEN pool_id IS NULL THEN auth.uid() = user_id ELSE public.can_write_pool(pool_id) END
  );

REVOKE UPDATE ON public.tasks FROM authenticated, anon;
GRANT UPDATE (title, category, frequency, next_due, status, pool_id) ON public.tasks TO authenticated;

UPDATE public.tasks t
SET pool_id = only_pool.id
FROM (
  SELECT user_id, (array_agg(id))[1] AS id
  FROM public.pools
  GROUP BY user_id
  HAVING count(*) = 1
) only_pool
WHERE t.pool_id IS NULL
  AND t.category = 'piscina'
  AND t.user_id = only_pool.user_id;
