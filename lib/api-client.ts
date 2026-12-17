import { request, APIRequestContext, APIResponse } from '@playwright/test';
import { settings } from './config';
import { accessToken } from './auth';
import { urlFor } from './api-services';

/**
 * Every call to the API goes through here: POST <gateway>/<api>/api/orchestrator with {"service": "...", "payload": {...}}.
 * Playwright's API request tool sends it. Nothing but the service name and the payload is ever logged or attached:
 * no token, no key, no header.
 */
export type Json = any; // answers are read by path, one field at a time

export interface ApiCall {
  service: string;
  /** The "payload" that was sent. */
  request: Record<string, unknown>;
  httpStatus: number;
  /** The whole answer {statusCode, statusMessage, payload}; null when the answer was not JSON (a gateway refusal, for example). */
  body: Json | null;
}

/** The "payload" of an answer: an object or a list. undefined when there is none. */
export function payloadOf(call: ApiCall): Json {
  const p = call.body?.payload;
  return p !== null && typeof p === 'object' ? p : undefined;
}

/** Text for a failed call (HTTP status, or the statusCode / statusMessage inside the answer). null when it succeeded. */
export function problemOf(call: ApiCall): string | null {
  const code = call.body?.statusCode;
  const message = call.body?.statusMessage ? ` (${call.body.statusMessage})` : '';
  if (call.httpStatus >= 400) return `${call.service}: HTTP ${call.httpStatus}${message}`;
  if (typeof code === 'number' && code >= 400) return `${call.service}: statusCode ${code}${message}`;
  return null;
}

let context: APIRequestContext | undefined;

async function apiContext(): Promise<APIRequestContext> {
  if (!context) context = await request.newContext({ timeout: settings().timeoutMs });
  return context;
}

export async function closeApiContext(): Promise<void> {
  if (context) {
    await context.dispose();
    context = undefined;
  }
}

async function send(url: string, envelope: unknown, withToken: boolean, freshToken: boolean): Promise<APIResponse> {
  const s = settings();
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (withToken) headers['Authorization'] = `Bearer ${await accessToken(freshToken)}`;
  if (s.apiKey) headers['X-Api-Key'] = s.apiKey;
  try {
    return await (await apiContext()).post(url, { headers, data: envelope });
  } catch (e) {
    // Playwright's error text carries a "Call log" with the request headers: keep only its first line.
    const first = (e instanceof Error ? e.message : 'error').split('\n')[0].replace(/\u001b\[[0-9;]*m/g, '').trim();
    throw new Error(`The call could not be made (${first})`);
  }
}

/** Call a service with the signed-in tester's token. A refusal (401) is retried once with a brand new token. */
export async function call(service: string, payload: Record<string, unknown>): Promise<ApiCall> {
  const url = urlFor(service);
  const envelope = { service, payload };
  let response = await send(url, envelope, true, false);
  if (response.status() === 401) response = await send(url, envelope, true, true);
  return toCall(service, payload, response);
}

async function toCall(service: string, payload: Record<string, unknown>, response: APIResponse): Promise<ApiCall> {
  let body: Json | null;
  try {
    body = JSON.parse(await response.text());
  } catch {
    body = null; // an answer that is not JSON (a gateway refusal, for example) is still an answer
  }
  return { service, request: payload, httpStatus: response.status(), body };
}
