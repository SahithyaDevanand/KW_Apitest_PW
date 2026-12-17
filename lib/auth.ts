import * as fs from 'fs';
import * as path from 'path';
import { PublicClientApplication, ICachePlugin, TokenCacheContext } from '@azure/msal-node';
import { settings, missing, missingMessage } from './config';

/**
 * Sign-in for the API tests.
 *
 * The gateway only accepts the token of a SIGNED-IN USER (scope "access_as_user"), so a client secret cannot be used.
 * The tester signs in once with a device code: a code and a Microsoft page appear in the terminal, and the tester signs in
 * there with their own account (SSO and MFA included). No password is typed by, or given to, the framework.
 *   one time (or when it has expired):   npm run login        (bash run-tests.sh does this for you, only when needed)
 * The refresh token is kept in .auth/msal-cache-node.json (git-ignored) and renews the access token for every later run.
 * Access tokens are kept in memory only. Nothing here prints, logs or attaches a token.
 */

let app: PublicClientApplication | undefined;

function cacheFile(): string {
  const custom = process.env.API_TOKEN_CACHE || settings().tokenCache;
  if (custom && custom.trim()) return custom.trim();
  return path.join(process.cwd(), '.auth', 'msal-cache-node.json');
}

const fileCache: ICachePlugin = {
  async beforeCacheAccess(ctx: TokenCacheContext): Promise<void> {
    const f = cacheFile();
    if (fs.existsSync(f)) ctx.tokenCache.deserialize(fs.readFileSync(f, 'utf8'));
  },
  async afterCacheAccess(ctx: TokenCacheContext): Promise<void> {
    if (!ctx.cacheHasChanged) return;
    const f = cacheFile();
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, ctx.tokenCache.serialize(), 'utf8');
  },
};

function client(): PublicClientApplication {
  if (!app) {
    const s = settings();
    if (missing(s).length) throw new Error(missingMessage(s));
    app = new PublicClientApplication({
      auth: { clientId: s.clientId, authority: s.authority },
      cache: { cachePlugin: fileCache },
    });
  }
  return app;
}

/** One-time sign-in. Returns the name of the account that signed in. */
export async function signInWithDeviceCode(): Promise<string> {
  const s = settings();
  const result = await client().acquireTokenByDeviceCode({
    scopes: s.scopes,
    deviceCodeCallback: (r) => console.log(r.message),
  });
  return result?.account?.username ?? 'unknown account';
}

const NOT_SIGNED_IN = () =>
  `Nobody is signed in for the API tests. Sign in once with: bash run-tests.sh   (or: npm run login)`;

async function firstAccount() {
  const accounts = await client().getTokenCache().getAllAccounts();
  return accounts.length ? accounts[0] : undefined;
}

/** The user name (e-mail) of the signed-in tester, as the application sends it in "createdBy" and "userId". */
export async function signedInUser(): Promise<string> {
  const account = await firstAccount();
  if (!account) throw new Error(NOT_SIGNED_IN());
  return account.username;
}

/**
 * An access token of the signed-in tester, renewed silently from the cache. The token is never printed.
 * With forceRefresh the cached token is not reused: a brand new one is asked for.
 */
export async function accessToken(forceRefresh = false): Promise<string> {
  const s = settings();
  if (missing(s).length) throw new Error(missingMessage(s));
  const account = await firstAccount();
  if (!account) throw new Error(NOT_SIGNED_IN());
  try {
    const r = await client().acquireTokenSilent({ scopes: s.scopes, account, forceRefresh });
    return r.accessToken;
  } catch (e) {
    const kind = e instanceof Error ? e.name : 'Error';
    throw new Error(`The saved sign-in could not be renewed (${kind}). Sign in again with: bash run-tests.sh   (or: npm run login)`);
  }
}

/** True when the saved sign-in still works: a token can be renewed without the browser. Nothing is printed. */
export async function savedSignInWorks(): Promise<boolean> {
  try {
    await accessToken(true);
    return true;
  } catch {
    return false;
  }
}
