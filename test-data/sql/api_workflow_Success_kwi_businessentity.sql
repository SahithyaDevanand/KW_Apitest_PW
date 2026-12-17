-- API TEST COPY (Kw_API_Testing). Same as the UI file, but the policy numbers use AT instead of UT (PAP-AT-...)
-- and the claim numbers that the tests type or look up start 262... instead of 261... so they never clash with the UI rows.
-- Run on db_kwtest. The UI rows stay untouched.
-- =====================================================================================================================
-- public.kwi_businessentity   workspace: ClaimsOperations
-- ONE policy row. Empty entitydata, like the policy row (PAP-3856-1274-26) behind the run that reached Approved.
--   policy PAP-AT-738452
-- Safe to run twice (WHERE NOT EXISTS).
-- =====================================================================================================================
-- 0. Before: expect 0 rows
SELECT entityname, entityvalue FROM public.kwi_businessentity
WHERE workspace = 'ClaimsOperations' AND entityname = 'policy_number' AND entityvalue = 'PAP-AT-738452';

-- 1. Insert the policy
INSERT INTO public.kwi_businessentity (workspace, entityname, entityvalue, entitydata, metadata)
SELECT 'ClaimsOperations', 'policy_number', 'PAP-AT-738452', '{}'::jsonb, '{}'::jsonb
WHERE NOT EXISTS (SELECT 1 FROM public.kwi_businessentity
                  WHERE workspace = 'ClaimsOperations' AND entityname = 'policy_number' AND entityvalue = 'PAP-AT-738452');

-- 2. After: expect 1 row
SELECT workspace, entityname, entityvalue, entitydata FROM public.kwi_businessentity
WHERE workspace = 'ClaimsOperations' AND entityname = 'policy_number' AND entityvalue = 'PAP-AT-738452';

-- Cleanup (run only when you want it gone):
-- DELETE FROM public.kwi_businessentity WHERE workspace = 'ClaimsOperations' AND entityname = 'policy_number' AND entityvalue = 'PAP-AT-738452';
