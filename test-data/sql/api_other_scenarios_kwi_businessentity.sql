-- API TEST COPY (Kw_API_Testing). Same as the UI file, but the policy numbers use AT instead of UT (PAP-AT-...)
-- and the claim numbers that the tests type or look up start 262... instead of 261... so they never clash with the UI rows.
-- Run on db_kwtest. The UI rows stay untouched.
-- =====================================================================================================================
-- public.kwi_businessentity   workspace: ClaimsOperations      (the normal table: IDP validates the policy number here)
-- Policy rows for the idp_Validation_fix and workflow_In_review scenarios. Empty entitydata, like the working policy row.
-- Safe to run twice (WHERE NOT EXISTS).
--   idp_Validation_error and system_Error need NO rows. Their numbers MUST NOT exist (checked at the end).
-- =====================================================================================================================
-- 0. Before: expect 0 rows
SELECT entityname, entityvalue FROM public.kwi_businessentity
WHERE workspace = 'ClaimsOperations' AND entityname = 'policy_number' AND entityvalue IN ('PAP-AT-846295','PAP-AT-264938','PAP-AT-587342');

-- idp_Validation_fix: the policy the tester types in IDP
INSERT INTO public.kwi_businessentity (workspace, entityname, entityvalue, entitydata, metadata)
SELECT 'ClaimsOperations', 'policy_number', 'PAP-AT-846295', '{}'::jsonb, '{}'::jsonb
WHERE NOT EXISTS (SELECT 1 FROM public.kwi_businessentity
                  WHERE workspace = 'ClaimsOperations' AND entityname = 'policy_number' AND entityvalue = 'PAP-AT-846295');

-- workflow_In_review: the policy printed on the demand letter (so IDP indexes the task)
INSERT INTO public.kwi_businessentity (workspace, entityname, entityvalue, entitydata, metadata)
SELECT 'ClaimsOperations', 'policy_number', 'PAP-AT-264938', '{}'::jsonb, '{}'::jsonb
WHERE NOT EXISTS (SELECT 1 FROM public.kwi_businessentity
                  WHERE workspace = 'ClaimsOperations' AND entityname = 'policy_number' AND entityvalue = 'PAP-AT-264938');

-- workflow_In_review: policy of claim 26209270021 (differs from the letter -> Policy number mismatch)
INSERT INTO public.kwi_businessentity (workspace, entityname, entityvalue, entitydata, metadata)
SELECT 'ClaimsOperations', 'policy_number', 'PAP-AT-587342', '{}'::jsonb, '{}'::jsonb
WHERE NOT EXISTS (SELECT 1 FROM public.kwi_businessentity
                  WHERE workspace = 'ClaimsOperations' AND entityname = 'policy_number' AND entityvalue = 'PAP-AT-587342');

-- 2. After: expect 3 rows
SELECT workspace, entityname, entityvalue, entitydata FROM public.kwi_businessentity
WHERE workspace = 'ClaimsOperations' AND entityname = 'policy_number' AND entityvalue IN ('PAP-AT-846295','PAP-AT-264938','PAP-AT-587342') ORDER BY 3;

-- 3. These MUST NOT exist (the failure scenarios depend on it): expect 0 rows
SELECT entityname, entityvalue FROM public.kwi_businessentity
WHERE workspace = 'ClaimsOperations' AND entityvalue IN ('26109270045','26109050011','26109400018','26109460029','12345678','PAP-AT-264999','PAP-AT-952736','PAP-AT-673958','PAP-AT-646295');

-- Cleanup (run only when you want them gone):
-- DELETE FROM public.kwi_businessentity WHERE workspace = 'ClaimsOperations' AND entityname = 'policy_number' AND entityvalue IN ('PAP-AT-846295','PAP-AT-264938','PAP-AT-587342');
