/** Asks again and again until something is true, or gives up with a clear message. */
export const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * @param what  what we wait for, in plain words
 * @param check gets a holder for "the last thing seen" (a status word, a count: never a token) and says whether we are done
 */
export async function until(
  what: string, timeoutSeconds: number, everySeconds: number,
  check: (lastSeen: { value: string }) => Promise<boolean>,
): Promise<void> {
  const lastSeen = { value: 'nothing yet' };
  const end = Date.now() + timeoutSeconds * 1000;
  for (;;) {
    if (await check(lastSeen)) return;
    if (Date.now() > end) {
      throw new Error(`Gave up after ${timeoutSeconds} seconds waiting for: ${what} (last seen: ${lastSeen.value})`);
    }
    await sleep(everySeconds * 1000);
  }
}
