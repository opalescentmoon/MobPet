// Pre-implementation audit tests for the HTTP contract. They describe what the
// API should guarantee. Tests marked `todo` expose a real gap found by the
// audit (see AUDIT_REPORT.md): node:test reports them but they do not fail the
// suite. Remove `todo` when the gap is fixed.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createApp } from '../src/app.js';
import { ChatRequestSchema } from '../src/routes/chat.routes.js';
import type { AIService } from '../src/services/ai/ai.service.js';
import { PlaceholderMessageClassifier } from '../src/services/message-classifier.service.js';
import { testAccounts } from './support/account-app.js';

const ai: AIService = { generateReply: async () => 'ok' };
const { accounts, token } = await testAccounts({ name: 'M' });
const app = createApp({
  ai,
  classifier: new PlaceholderMessageClassifier(),
  historyLimit: 20,
  classifierTimeoutMs: 200,
  crisisDefaultLocale: 'id',
  includeUnverifiedCrisisContacts: true,
  accounts,
});

const post = (body: string) =>
  app.request('/api/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body,
  });

describe('chat API contract (audit)', () => {
  it('unknown extra fields are ignored, not echoed or stored', async () => {
    const res = await post(JSON.stringify({ message: 'hi', character: { name: 'M', isAdmin: true }, history: [], extra: 1 }));
    assert.equal(res.status, 200);
    assert.deepEqual(Object.keys((await res.json()) as object).sort(), ['data', 'ok']);
  });

  it('every error response has the {ok:false, error:{code,message}} shape and an X-Request-Id', async () => {
    for (const res of [await post('{bad'), await post('{}'), await app.request('/nope')]) {
      assert.ok(res.status >= 400 && res.status < 500);
      assert.ok(res.headers.get('x-request-id'));
      const body = (await res.json()) as { ok: boolean; error: { code: string; message: string } };
      assert.equal(body.ok, false);
      assert.equal(typeof body.error.code, 'string');
      assert.equal(typeof body.error.message, 'string');
    }
  });

  it('a character saved from the one-string styleRules form can be sent back as the list the app sends', { todo: 'AUDIT: a single string may be 2000 chars, but a list item may be only 500 (routes/chat.routes.ts)' }, () => {
    const first = ChatRequestSchema.parse({ message: 'hi', character: { name: 'M', styleRules: 'x'.repeat(2000) } });
    // What a stored character looks like when Flutter sends it back (List<String>).
    const again = ChatRequestSchema.safeParse({ message: 'hi', character: first.character });
    assert.equal(again.success, true, 'round trip of a valid character must be accepted');
  });

  it('an oversized request body is refused before it is parsed (413)', async () => {
    const res = await post(JSON.stringify({ message: 'hi', character: { name: 'M' }, history: [], pad: 'x'.repeat(5 * 1024 * 1024) }));
    assert.equal(res.status, 413);
    assert.ok(res.headers.get('x-request-id'));
    const body = (await res.json()) as { ok: boolean; error: { code: string; message: string } };
    assert.equal(body.ok, false);
    assert.equal(body.error.code, 'PAYLOAD_TOO_LARGE');
  });
});
