#!/usr/bin/env bash
# Checks the saved sign-in (asks you to sign in only if it is needed), then runs the API tests.
#
#   bash run-tests.sh                      -> the environment of env.json, the tag @regression
#   bash run-tests.sh stage                -> another environment (config/stage.json; without it, env.json decides)
#   bash run-tests.sh kwtest @excel        -> the scenarios of the Excel workbook (scenarios/*.xlsx)
#   bash run-tests.sh kwtest @scenario1    -> IDP success + workflow success
#   bash run-tests.sh kwtest @scenario2    -> IDP failure + recovery, workflow failure + recovery
#   bash run-tests.sh check                -> only checks the workbook for mistakes; calls nothing
#
# The environment name and the tag can come in any order. Then open the Allure report with: npm run allure

cd "$(dirname "$0")" || exit 1
TAGS=""
for arg in "$@"; do
  case "$arg" in
    check) CHECK_ONLY=yes ;;
    *@*) TAGS="$arg" ;;
    *) TEST_ENV="$arg" ;;
  esac
done
TAGS="${TAGS:-@regression}"
[ -n "$TEST_ENV" ] && export TEST_ENV   # empty: env.json "active_config" decides

if [ ! -d node_modules/exceljs ]; then
  echo "Installing the packages (about a minute, only when something is missing) ..."
  npm install --no-audit --no-fund || { echo "npm install failed. The tests were not started."; exit 1; }
fi

if [ "$CHECK_ONLY" = "yes" ]; then
  exec npm run --silent check
fi

echo "1/3  Reading the workbook ..."
npm run --silent features || { echo "The workbook has mistakes (listed above). The tests were not started."; exit 1; }

echo "2/3  Checking the sign-in for ${TEST_ENV:-the env.json environment} ..."
npm run --silent login || { echo "Sign-in failed. The tests were not started."; exit 1; }

echo "3/3  Running the tests with the tag $TAGS on ${TEST_ENV:-the env.json environment} ..."
npx cucumber-js --tags "$TAGS"
