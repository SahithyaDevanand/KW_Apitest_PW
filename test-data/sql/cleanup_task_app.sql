-- Removes ONE test task from the APPLICATION tables (the kw_ tables: the task, its documents, its audit log, its service log).
-- Run it AFTER (or before) cleanup_task.sql, which removes the same task from the Insights tables (kwi_).
--
-- HOW TO USE (pgAdmin, Query Tool on db_kwtest):
--   1. Change v_task below to the task id of the test task (the tool prepares this file for you with the id filled in).
--   2. Run it as it is. It only COUNTS (v_dry = true). Open the "Messages" tab: it lists every table and how many rows it would delete.
--   3. If the list looks right, change  v_dry := true  to  v_dry := false  and run it again. It deletes in ONE transaction:
--      if anything fails (a table that still refers to the task, for example), nothing is deleted.
--
-- SAFETY (the script stops with a message instead of deleting when any of these is not true):
--   - the database is db_kwtest
--   - the task id was made by the API tests (T20261215-165133-609000: it always ends with 000)
--   - the task exists in kw_task
--   - if the Insights tables know the task, its policy is a test policy (PAP-AT-...)
--   - only these four tables are touched: kw_auditlog, kw_transaction, kw_document, kw_task
--   - the configuration tables (kw_group, kw_workspace, kw_ingestionmaster, kw_mcp_tools) are never touched
-- The script looks for the columns taskid, documentid, primaryid and secondaryid by itself and tells you which one it used.
-- A table without any of them is skipped and reported, never guessed.

DO $$
DECLARE
  v_task   text    := 'T20261215-165133-609000';   -- <<< the test task to remove
  v_dry    boolean := true;                        -- <<< true = only count; false = really delete
  v_tables text[]  := ARRAY['kw_auditlog', 'kw_transaction', 'kw_document', 'kw_task'];   -- children first, the task last
  v_policy text;
  v_docs   text[]  := '{}';
  t        text;
  c_task   boolean; c_doc boolean; c_prim boolean; c_sec boolean;
  conds    text[];
  used     text[];
  n        bigint;
BEGIN
  IF current_database() <> 'db_kwtest' THEN
    RAISE EXCEPTION 'Stopped: this is %, not db_kwtest.', current_database();
  END IF;
  IF v_task !~ '^T[0-9]{8}-[0-9]{6}-[0-9]{3}000$' THEN
    RAISE EXCEPTION 'Stopped: "%" is not an id made by the API tests (it looks like T20261215-165133-609000 and ends with 000).', v_task;
  END IF;
  IF to_regclass('public.kw_task') IS NULL THEN
    RAISE EXCEPTION 'Stopped: the table kw_task was not found.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'kw_task' AND column_name = 'taskid') THEN
    RAISE EXCEPTION 'Stopped: kw_task has no column called taskid. Send the column list of kw_task and adapt the script.';
  END IF;
  EXECUTE 'SELECT count(*) FROM kw_task WHERE taskid::text = $1' INTO n USING v_task;
  IF n = 0 THEN
    RAISE EXCEPTION 'Stopped: task % was not found in kw_task (nothing to delete).', v_task;
  END IF;
  IF to_regclass('public.kwi_task') IS NOT NULL THEN
    SELECT entityvalue INTO v_policy FROM kwi_task WHERE taskid = v_task LIMIT 1;
    IF v_policy IS NOT NULL AND v_policy NOT LIKE 'PAP-AT-%' THEN
      RAISE EXCEPTION 'Stopped: the policy of this task is not a test policy (PAP-AT-...).';
    END IF;
  END IF;

  -- the documents of this task (their ids may appear in the other tables)
  IF to_regclass('public.kw_document') IS NOT NULL
     AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'kw_document' AND column_name = 'documentid')
     AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'kw_document' AND column_name = 'taskid') THEN
    EXECUTE 'SELECT coalesce(array_agg(documentid::text), ''{}'') FROM kw_document WHERE taskid::text = $1' INTO v_docs USING v_task;
  END IF;
  RAISE NOTICE 'Task % (policy %), % document(s). Mode: %', v_task, coalesce(v_policy, 'not in Insights'), coalesce(array_length(v_docs, 1), 0),
    CASE WHEN v_dry THEN 'DRY RUN (nothing is deleted)' ELSE 'DELETING' END;

  FOREACH t IN ARRAY v_tables LOOP
    IF to_regclass('public.' || t) IS NULL THEN
      RAISE NOTICE '  %: table not found, skipped', rpad(t, 20);
      CONTINUE;
    END IF;
    SELECT bool_or(column_name = 'taskid'), bool_or(column_name = 'documentid'), bool_or(column_name = 'primaryid'), bool_or(column_name = 'secondaryid')
      INTO c_task, c_doc, c_prim, c_sec
      FROM information_schema.columns WHERE table_schema = 'public' AND table_name = t;
    conds := '{}'; used := '{}';
    IF coalesce(c_task, false) THEN conds := array_append(conds, 'taskid::text = $1'::text); used := array_append(used, 'taskid'::text); END IF;
    IF coalesce(c_doc, false) AND NOT coalesce(c_task, false) THEN conds := array_append(conds, 'documentid::text = ANY ($2)'::text); used := array_append(used, 'documentid'::text); END IF;
    IF coalesce(c_prim, false) THEN conds := array_append(conds, '(primaryid::text = $1 OR primaryid::text = ANY ($2))'::text); used := array_append(used, 'primaryid'::text); END IF;
    IF coalesce(c_sec, false) THEN conds := array_append(conds, '(secondaryid::text = $1 OR secondaryid::text = ANY ($2))'::text); used := array_append(used, 'secondaryid'::text); END IF;
    IF array_length(conds, 1) IS NULL THEN
      RAISE NOTICE '  %: no taskid / documentid / primaryid column, skipped (check by hand)', rpad(t, 20);
      CONTINUE;
    END IF;
    EXECUTE format('SELECT count(*) FROM %I WHERE %s', t, array_to_string(conds, ' OR ')) INTO n USING v_task, v_docs;
    IF NOT v_dry AND n > 0 THEN
      EXECUTE format('DELETE FROM %I WHERE %s', t, array_to_string(conds, ' OR ')) USING v_task, v_docs;
    END IF;
    RAISE NOTICE '  %: % row(s) %   (matched by %)', rpad(t, 20), n, CASE WHEN v_dry THEN 'would be deleted' ELSE 'deleted' END, array_to_string(used, ', ');
  END LOOP;
END $$;
