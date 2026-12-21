// Firebase Cloud Messaging (HTTP v1 API) with a service account.
//
// The service account key stays on the server (FCM_SERVICE_ACCOUNT_FILE or
// FCM_SERVICE_ACCOUNT_JSON). The Flutter app only holds its public Firebase
// app config and its own device token.
import { readFileSync } from 'node:fs';

import { JWT } from 'google-auth-library';

import type { PushMessage, PushResult, PushSender } from './push-sender.js';

const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
const SEND_TIMEOUT_MS = 10_000;

export interface ServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
}

/** Reads the key from a file path or an inline JSON string. Throws a message without the key's content. */
export function loadServiceAccount(source: { file?: string; json?: string }): ServiceAccount {
  let raw: string;
  try {
    raw = source.json ?? readFileSync(source.file!, 'utf8');
  } catch {
    throw new Error('FCM service account file could not be read (FCM_SERVICE_ACCOUNT_FILE).');
  }
  let parsed: Partial<ServiceAccount>;
  try {
    parsed = JSON.parse(raw) as Partial<ServiceAccount>;
  } catch {
    throw new Error('FCM service account is not valid JSON.');
  }
  if (!parsed.project_id || !parsed.client_email || !parsed.private_key) {
    throw new Error('FCM service account is missing project_id, client_email or private_key.');
  }
  return parsed as ServiceAccount;
}

export class FcmPushSender implements PushSender {
  readonly enabled = true;
  readonly #auth: JWT;
  readonly #url: string;

  constructor(
    account: ServiceAccount,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {
    this.#auth = new JWT({ email: account.client_email, key: account.private_key, scopes: [SCOPE] });
    this.#url = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(account.project_id)}/messages:send`;
  }

  async send(message: PushMessage): Promise<PushResult> {
    let accessToken: string | null | undefined;
    try {
      accessToken = (await this.#auth.getAccessToken()).token;
    } catch (error) {
      return { status: 'failed', reason: `auth: ${error instanceof Error ? error.message : 'unknown'}` };
    }
    if (!accessToken) return { status: 'failed', reason: 'auth: no access token' };

    let response: Response;
    try {
      response = await this.fetchImpl(this.#url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: {
            token: message.token,
            notification: { title: message.title, body: message.body },
            data: message.data,
            android: { priority: 'HIGH', notification: { tag: 'mobpet-inactivity' } },
          },
        }),
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      });
    } catch (error) {
      return { status: 'failed', reason: `network: ${error instanceof Error ? error.name : 'unknown'}` };
    }
    return interpretFcmResponse(response.status, await response.text().catch(() => ''));
  }
}

/**
 * FCM v1 errors: UNREGISTERED (404) and INVALID_ARGUMENT naming the token
 * (400) mean the token is dead. Everything else is treated as temporary.
 */
export function interpretFcmResponse(status: number, body: string): PushResult {
  if (status >= 200 && status < 300) return { status: 'sent' };
  let errorCode = '';
  try {
    const parsed = JSON.parse(body) as {
      error?: { status?: string; message?: string; details?: { errorCode?: string }[] };
    };
    errorCode = parsed.error?.details?.find((d) => d.errorCode)?.errorCode ?? parsed.error?.status ?? '';
    if (errorCode === 'UNREGISTERED' || status === 404) return { status: 'invalid_token' };
    if (errorCode === 'INVALID_ARGUMENT' && /token/i.test(parsed.error?.message ?? '')) {
      return { status: 'invalid_token' };
    }
  } catch {
    if (status === 404) return { status: 'invalid_token' };
  }
  return { status: 'failed', reason: `fcm ${status}${errorCode ? ` ${errorCode}` : ''}` };
}
