-- API TEST COPY (Kw_API_Testing). Same as the UI file, but the policy numbers use AT instead of UT (PAP-AT-...)
-- and the claim numbers that the tests type or look up start 262... instead of 261... so they never clash with the UI rows.
-- Run on db_kwtest. The UI rows stay untouched.
-- =====================================================================================================================
-- public.kwi_mcp_businessentity   workspace: ClaimsOperations   (read by the Claims MCP tools)
-- ONE claim row, same shape as the claim that already reaches Approved (26041500031).
--   claim  26208900123   policy PAP-AT-738452   insured Marcus Bell   VIN 4T1G11AK2NU318659   date of loss 09/16/2026
-- Safe to run twice (WHERE NOT EXISTS).
-- =====================================================================================================================
-- 0. Before: expect 0 rows
SELECT entityname, entityvalue FROM public.kwi_mcp_businessentity
WHERE workspace = 'ClaimsOperations' AND entityname = 'claim_numbers' AND entityvalue = '26208900123';

-- 1. Insert the claim
INSERT INTO public.kwi_mcp_businessentity (workspace, entityname, entityvalue, entitydata, metadata)
SELECT 'ClaimsOperations', 'claim_numbers', '26208900123',
       $j${
 "parties": [
  {
   "role": "Insured",
   "injured": false,
   "partyId": "PTY-001",
   "isDriver": true,
   "lastName": "Bell",
   "firstName": "Marcus"
  }
 ],
 "injuries": [],
 "payments": [
  {
   "amount": 0,
   "status": "Pending",
   "payeeName": "SOUTHSIDE COLLISION CENTER",
   "payeeType": "Vendor",
   "paymentId": "PAY-001",
   "exposureId": "EXP-001",
   "paymentDate": null,
   "paymentMethod": "Check"
  }
 ],
 "documents": [
  {
   "fileName": "fnol_26208900123.pdf",
   "documentId": "DOC-101",
   "documentType": "FNOL Form",
   "receivedDate": "2026-09-17"
  },
  {
   "fileName": "RepairEstimate_API_Success.pdf",
   "documentId": "DOC-102",
   "documentType": "Repair Estimate",
   "receivedDate": "2026-09-21"
  },
  {
   "fileName": "AdjusterNote_Authority25k_API.pdf",
   "documentId": "DOC-103",
   "documentType": "Adjuster File Note",
   "receivedDate": "2026-10-05"
  }
 ],
 "exposures": [
  {
   "status": "Open",
   "assetId": "VEH-001",
   "reserve": 5482.15,
   "deductible": 500,
   "exposureId": "EXP-001",
   "paidToDate": 0,
   "coverageCode": "COLL",
   "coverageName": "Collision",
   "claimantPartyId": "PTY-001"
  }
 ],
 "totalPaid": 0,
 "adjusterId": "ADJ-2211",
 "claimLimit": 50000,
 "fatalities": false,
 "fraudScore": null,
 "activityLog": [
  {
   "note": "First notice of loss received.",
   "performedBy": "System",
   "activityDate": "2026-09-17T09:30:00-05:00",
   "activityType": "FNOL Received"
  },
  {
   "note": "Assigned to Priya Nair.",
   "performedBy": "Mark Allen",
   "activityDate": "2026-09-17T11:00:00-05:00",
   "activityType": "Adjuster Assigned"
  },
  {
   "note": "Repair estimate of $5,482.15 received from Southside Collision Center.",
   "performedBy": "System",
   "activityDate": "2026-09-21T10:15:00-05:00",
   "activityType": "Estimate Received"
  },
  {
   "note": "First-party collision claim. No third party, no injury, no liens, no suit. Handler settlement authority is $25,000.00.",
   "performedBy": "Priya Nair",
   "activityDate": "2026-10-05T14:00:00-05:00",
   "activityType": "File Note Added"
  }
 ],
 "causeOfLoss": "Collision",
 "damageAreas": [
  "Bumper cover, front",
  "Headlamp assembly, LH",
  "Fender, LH front",
  "Hood (blend)",
  "Radiator support, upper"
 ],
 "netIncurred": 5482.15,
 "siuReferred": false,
 "adjusterName": "Priya Nair",
 "assignedTeam": "Auto Physical Damage",
 "claimDetails": {
  "status": "Open",
  "lossType": "Collision",
  "severity": "Moderate",
  "claimType": "Auto",
  "subStatus": "Under Investigation",
  "closedDate": null,
  "dateOfLoss": "09/16/2026",
  "reportedBy": "Policyholder",
  "timeOfLoss": "17:45",
  "claimNumber": "26208900123",
  "closeReason": null,
  "reopenCount": 0,
  "reportedDate": "2026-09-17",
  "reportingChannel": "Email",
  "jurisdictionState": "TX"
 },
 "inLitigation": false,
 "lossLocation": {
  "city": "Austin",
  "line1": "S Congress Ave & W Oltorf St",
  "state": "TX",
  "postalCode": "78745"
 },
 "totalReserve": 5482.15,
 "policyDetails": {
  "carrier": "Meridian Pacific Casualty Insurance Company",
  "policyType": "Personal Auto",
  "policyNumber": "PAP-AT-738452",
  "coverageVerified": true,
  "policyStatusAtLoss": "Active"
 },
 "policyEndDate": "2027-01-01",
 "currentReserve": 5482.15,
 "initialReserve": 5482.15,
 "totalRecovered": 0,
 "catastropheCode": null,
 "lossDescription": "First-party collision claim for the insured's own vehicle. No third party involved.",
 "policyStartDate": "2026-07-01",
 "injuriesReported": false,
 "involvedVehicles": [
  {
   "vin": "4T1G11AK2NU318659",
   "make": "Toyota",
   "year": 2022,
   "model": "Camry SE",
   "totalLoss": false,
   "vehicleId": "VEH-001",
   "ownerPartyId": "PTY-001",
   "damageDescription": "Front bumper, left headlamp, left front fender and radiator support damage"
  }
 ],
 "policeReportFiled": false,
 "faultDetermination": "Pending",
 "policeReportNumber": null,
 "estimatesAndRepairs": [
  {
   "assetId": "VEH-001",
   "estimateId": "EST-001",
   "rentalDays": 0,
   "vendorName": "Southside Collision Center",
   "rentalVendor": null,
   "repairStatus": "Awaiting Approval",
   "estimateAmount": 5482.15,
   "rentalRequired": false
  }
 ],
 "comparativeNegligence": false,
 "insuredFaultPercentage": null,
 "claimantFaultPercentage": null
}$j$::jsonb,
       '{}'::jsonb
WHERE NOT EXISTS (SELECT 1 FROM public.kwi_mcp_businessentity
                  WHERE workspace = 'ClaimsOperations' AND entityname = 'claim_numbers' AND entityvalue = '26208900123');

-- 2. After: expect 1 row, policy PAP-AT-738452, date of loss 09/16/2026
SELECT entityvalue, entitydata->'policyDetails'->>'policyNumber' AS policy,
       entitydata->'claimDetails'->>'dateOfLoss' AS date_of_loss, entitydata->>'currentReserve' AS reserve
FROM public.kwi_mcp_businessentity
WHERE workspace = 'ClaimsOperations' AND entityname = 'claim_numbers' AND entityvalue = '26208900123';

-- Cleanup (run only when you want it gone):
-- DELETE FROM public.kwi_mcp_businessentity WHERE workspace = 'ClaimsOperations' AND entityname = 'claim_numbers' AND entityvalue = '26208900123';
