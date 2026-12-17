import { savedSignInWorks, signedInUser, signInWithDeviceCode } from './auth';
import { blockedReason, missing, missingMessage } from './config';

/**
 * Sign-in for the API tests, only when it is needed.
 * If the saved sign-in still works, nothing is asked. Otherwise the one-time code sign-in starts.
 *   npm run login        (bash run-tests.sh runs it before the tests)
 */
async function main(): Promise<void> {
  try {
    if (blockedReason()) throw new Error(blockedReason());
    if (missing().length) throw new Error(missingMessage());
    if (await savedSignInWorks()) {
      console.log(`The saved sign-in still works (${await signedInUser()}). No sign-in needed.`);
      return;
    }
    console.log('The saved sign-in is missing or has expired. Please sign in:');
    const who = await signInWithDeviceCode();
    console.log(`\nSigned in as ${who}. The API tests can now call the API as this account.`);
  } catch (e) {
    console.error(`\nSign-in failed: ${e instanceof Error ? e.message : 'unknown error'}`);
    process.exit(1);
  }
}

main();
