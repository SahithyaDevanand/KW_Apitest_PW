-- Removes ONE test task (and the rows that belong only to it) from the Insights tables, so its policy no longer blocks the next run.
--
-- HOW TO USE (pgAdmin, Query Tool on db_kwtest):
--   1. Change v_task below to the task id of the OLD test task (the T2026... id from  SELECT * FROM kwi_task WHERE entityvalue = 'PAP-AT-846295').
--   2. Run it as it is. It only COUNTS (v_dry = true). Open the "Messages" tab: it lists every table and how many rows it would delete.
--   3. If the list looks right, change  v_dry := true  to  v_dry := false  and run it again. It deletes in ONE transaction:
--      if anything fails, nothing is deleted.
--
-- SAFETY (the script stops with a message instead of deleting when any of these is not true):
--   - the database is db_kwtest
--   - the task id looks like an API-test task id (T20261214-172441-491000)
--   - the task exists and its policy is a test policy (PAP-AT-...)
--   - a workflow is removed only when NO OTHER task uses it
-- kwi_transaction (the service log) is cleaned by task id (primaryid / secondaryid).
-- It never touches the kw_ tables (tasks, documents and users of the application itself), only the kwi_ (Insights) tables.

DO $$
DECLARE
  v_task   text    := 'T20261214-172441-491000';   -- <<< the test task to remove
  v_dry    boolean := true;                        -- <<< true = only count; false = really delete
  v_policy text;
  v_exec   text[];
  v_shared text[];
  r        record;
  n        bigint;
BEGIN
  IF current_database() <> 'db_kwtest' THEN
    RAISE EXCEPTION 'Stopped: this is %, not db_kwtest.', current_database();
  END IF;
  IF v_task !~ '^T[0-9]{8}-[0-9]{6}-[0-9]{6}$' THEN
    RAISE EXCEPTION 'Stopped: "%" does not look like an API-test task id (T20261214-172441-491000).', v_task;
  END IF;
  SELECT entityvalue INTO v_policy FROM kwi_task WHERE taskid = v_task LIMIT 1;
  IF v_policy IS NULL THEN
    RAISE EXCEPTION 'Stopped: task % was not found in kwi_task (nothing to delete).', v_task;
  END IF;
  IF v_policy NOT LIKE 'PAP-AT-%' THEN
    RAISE EXCEPTION 'Stopped: the policy of this task is not a test policy (PAP-AT-...).';
  END IF;

  -- the workflow runs of this task, and the ones another task also uses (those are kept)
  SELECT coalesce(array_agg(DISTINCT executionid), '{}') INTO v_exec FROM kwi_task_workflow WHERE taskid = v_task;
  SELECT coalesce(array_agg(DISTINCT executionid), '{}') INTO v_shared FROM kwi_task_workflow
    WHERE executionid = ANY (v_exec) AND taskid <> v_task;
  v_exec := ARRAY(SELECT e FROM unnest(v_exec) e WHERE e <> ALL (v_shared));
  IF array_length(v_shared, 1) > 0 THEN
    RAISE NOTICE 'Kept % workflow run(s): another task uses them too.', array_length(v_shared, 1);
  END IF;
  RAISE NOTICE 'Task % (policy %), % workflow run(s) of its own. Mode: %', v_task, v_policy, coalesce(array_length(v_exec, 1), 0),
    CASE WHEN v_dry THEN 'DRY RUN (nothing is deleted)' ELSE 'DELETING' END;

  -- every kwi_ table that has a taskid or an executionid column, children first, then documents, the task, the workflow
  FOR r IN
    SELECT c.table_name,
           bool_or(c.column_name = 'taskid') AS has_task
    FROM information_schema.columns c
    JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name
    WHERE c.table_schema = 'public' AND t.table_type = 'BASE TABLE'
      AND c.table_name LIKE 'kwi\_%' AND c.column_name IN ('taskid', 'executionid')
    GROUP BY c.table_name
    ORDER BY CASE
               WHEN bool_or(c.column_name = 'taskid') AND bool_or(c.column_name = 'executionid') THEN 1
               WHEN c.table_name = 'kwi_document' THEN 3
               WHEN c.table_name = 'kwi_task' THEN 4
               WHEN c.table_name = 'kwi_workflow' THEN 5
               ELSE 2 END,
             c.table_name
  LOOP
    IF r.has_task THEN
      EXECUTE format('SELECT count(*) FROM %I WHERE taskid = $1', r.table_name) INTO n USING v_task;
      IF NOT v_dry AND n > 0 THEN EXECUTE format('DELETE FROM %I WHERE taskid = $1', r.table_name) USING v_task; END IF;
    ELSE
      EXECUTE format('SELECT count(*) FROM %I WHERE executionid = ANY ($1)', r.table_name) INTO n USING v_exec;
      IF NOT v_dry AND n > 0 THEN EXECUTE format('DELETE FROM %I WHERE executionid = ANY ($1)', r.table_name) USING v_exec; END IF;
    END IF;
    RAISE NOTICE '  %: % row(s) %', rpad(r.table_name, 32), n, CASE WHEN v_dry THEN 'would be deleted' ELSE 'deleted' END;
  END LOOP;

  -- the log of the services (triage and others): rows that name this task as primaryid or secondaryid
  IF to_regclass('public.kwi_transaction') IS NOT NULL THEN
    SELECT count(*) INTO n FROM kwi_transaction WHERE primaryid = v_task OR secondaryid = v_task;
    IF NOT v_dry AND n > 0 THEN DELETE FROM kwi_transaction WHERE primaryid = v_task OR secondaryid = v_task; END IF;
    RAISE NOTICE '  %: % row(s) %', rpad('kwi_transaction', 32), n, CASE WHEN v_dry THEN 'would be deleted' ELSE 'deleted' END;
    -- rows that name only the workflow run are reported, not deleted
    IF coalesce(array_length(v_exec, 1), 0) > 0 THEN
      SELECT count(*) INTO n FROM kwi_transaction
        WHERE (primaryid = ANY (v_exec) OR secondaryid = ANY (v_exec)) AND primaryid <> v_task AND coalesce(secondaryid, '') <> v_task;
      IF n > 0 THEN RAISE NOTICE '  (% more kwi_transaction row(s) name only the workflow run; they are left alone)', n; END IF;
    END IF;
  END IF;
END $$;
