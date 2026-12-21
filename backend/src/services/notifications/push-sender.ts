/** One system notification to one device. */
export interface PushMessage {
  token: string;
  title: string;
  body: string;
  /** String key/values delivered to the app (e.g. where a tap should go). */
  data: Record<string, string>;
}

/**
 * - `sent`: the provider accepted it.
 * - `invalid_token`: the token is dead (app uninstalled, token rotated); remove it.
 * - `failed`: a temporary or configuration problem; try again later.
 */
export type PushResult = { status: 'sent' } | { status: 'invalid_token' } | { status: 'failed'; reason: string };

export interface PushSender {
  /** False when no provider is configured: nothing can be delivered. */
  readonly enabled: boolean;
  send(message: PushMessage): Promise<PushResult>;
}

/** Used when no push credentials are configured: delivers nothing. */
export class DisabledPushSender implements PushSender {
  readonly enabled = false;
  async send(): Promise<PushResult> {
    return { status: 'failed', reason: 'push notifications are not configured' };
  }
}
