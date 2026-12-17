-- 1 of 2. Table: public.kwi_businessentity (the NORMAL business entity table). Policy numbers ONLY. Workspace ClaimsOperations.
-- Paste on db_kwtest and run the whole file (F5, nothing selected). Safe to run twice (WHERE NOT EXISTS).
-- Same shape as the UI rows (entitydata '{}', metadata '{}'), with AT instead of UT.

-- 0. Before: expect 0 rows
SELECT entityname, entityvalue FROM public.kwi_businessentity
WHERE workspace = 'ClaimsOperations' AND entityname = 'policy_number'
  AND entityvalue IN ('PAP-AT-738452','PAP-AT-846295','PAP-AT-264938','PAP-AT-587342');

-- workflow success (AdjusterNote_Authority25k_API.pdf + RepairEstimate_API_Success.pdf)
INSERT INTO public.kwi_businessentity (workspace, entityname, entityvalue, entitydata, metadata)
SELECT 'ClaimsOperations', 'policy_number', 'PAP-AT-738452', '{}'::jsonb, '{}'::jsonb
WHERE NOT EXISTS (SELECT 1 FROM public.kwi_businessentity
                  WHERE workspace = 'ClaimsOperations' AND entityname = 'policy_number' AND entityvalue = 'PAP-AT-738452');

-- IDP fix: the policy the reviewer types (FixThenApprove_AT.pdf itself carries PAP-AT-952736, which must NOT exist)
INSERT INTO public.kwi_businessentity (workspace, entityname, entityvalue, entitydata, metadata)
SELECT 'ClaimsOperations', 'policy_number', 'PAP-AT-846295', '{}'::jsonb, '{}'::jsonb
WHERE NOT EXISTS (SELECT 1 FROM public.kwi_businessentity
                  WHERE workspace = 'ClaimsOperations' AND entityname = 'policy_number' AND entityvalue = 'PAP-AT-846295');

-- workflow in review: the policy printed on the demand letter (DemandLetter_UnknownClaim_API.pdf)
INSERT INTO public.kwi_businessentity (workspace, entityname, entityvalue, entitydata, metadata)
SELECT 'ClaimsOperations', 'policy_number', 'PAP-AT-264938', '{}'::jsonb, '{}'::jsonb
WHERE NOT EXISTS (SELECT 1 FROM public.kwi_businessentity
                  WHERE workspace = 'ClaimsOperations' AND entityname = 'policy_number' AND entityvalue = 'PAP-AT-264938');

-- workflow in review: policy of the existing claim 26209270021 (differs from the letter -> Policy number mismatch)
INSERT INTO public.kwi_businessentity (workspace, entityname, entityvalue, entitydata, metadata)
SELECT 'ClaimsOperations', 'policy_number', 'PAP-AT-587342', '{}'::jsonb, '{}'::jsonb
WHERE NOT EXISTS (SELECT 1 FROM public.kwi_businessentity
                  WHERE workspace = 'ClaimsOperations' AND entityname = 'policy_number' AND entityvalue = 'PAP-AT-587342');

-- 2. After: expect 4 rows
SELECT workspace, entityname, entityvalue, entitydata FROM public.kwi_businessentity
WHERE workspace = 'ClaimsOperations' AND entityname = 'policy_number'
  AND entityvalue IN ('PAP-AT-738452','PAP-AT-846295','PAP-AT-264938','PAP-AT-587342') ORDER BY 3;

-- 3. These MUST NOT exist (the validation-error and unknown-claim scenarios depend on it): expect 0 rows
SELECT entityname, entityvalue FROM public.kwi_businessentity
WHERE workspace = 'ClaimsOperations' AND entityvalue IN ('26109270045','26109050011','12345678','PAP-AT-952736');

-- Cleanup (run only when you want them gone):
-- DELETE FROM public.kwi_businessentity WHERE workspace = 'ClaimsOperations' AND entityname = 'policy_number'
--   AND entityvalue IN ('PAP-AT-738452','PAP-AT-846295','PAP-AT-264938','PAP-AT-587342');
