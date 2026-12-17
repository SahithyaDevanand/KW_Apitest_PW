# PowerShell version of run-tests.sh (no bash needed).
#   .\run-tests.ps1                      -> environment of env.json, the tag @regression
#   .\run-tests.ps1 kwtest @scenario1    -> Scenario 1 on kwtest
#   .\run-tests.ps1 kwtest @scenario2    -> Scenario 2
#   .\run-tests.ps1 check                -> only checks the workbook; calls nothing
Set-Location $PSScriptRoot
$tags = ''; $checkOnly = $false
foreach ($a in $args) {
  if ($a -eq 'check') { $checkOnly = $true }
  elseif ($a -like '*@*') { $tags = $a }
  else { $env:TEST_ENV = $a }
}
if (-not $tags) { $tags = '@regression' }
$envName = if ($env:TEST_ENV) { $env:TEST_ENV } else { 'the env.json environment' }

if (-not (Test-Path node_modules/exceljs)) {
  Write-Host 'Installing the packages ...'
  npm install --no-audit --no-fund; if ($LASTEXITCODE) { Write-Host 'npm install failed.'; exit 1 }
}
if ($checkOnly) { npm run --silent check; exit $LASTEXITCODE }

Write-Host '1/3  Reading the workbook ...'
npm run --silent features; if ($LASTEXITCODE) { Write-Host 'The workbook has mistakes (listed above). The tests were not started.'; exit 1 }
Write-Host "2/3  Checking the sign-in for $envName ..."
npm run --silent login; if ($LASTEXITCODE) { Write-Host 'Sign-in failed. The tests were not started.'; exit 1 }
Write-Host "3/3  Running the tests with the tag $tags on $envName ..."
npx cucumber-js --tags $tags
exit $LASTEXITCODE
