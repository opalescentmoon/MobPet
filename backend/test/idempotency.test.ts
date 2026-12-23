import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createApp } from '../src/app.js';
import { AIServiceError, type AIService } from '../src/services/ai/ai.service.js';
import { PlaceholderMessageClassifier } from '../src/services/message-classifier.service.js';
import type { AIContext } from '../src/types/chat.types.js';
import { testAccounts } from './support/account-app.js';

class CountingAI implements AIService {
  calls = 0;
  release!: () => void;
  private gate: Promise<void> = Promise.resolve();
  constructor(private fail = false) {}
  hold() {
    this.gate = new Promise((resolve) => (this.release = resolve));
  }
  async generateReply(_context: AIContext) {
    const n = ++this.calls;
    await this.gate;
    if (this.fail && n === 1) throw new AIServiceError('timeout', 'slow');
    return `reply #${n}`;
  }
}

async function setup(ai: AIService) {
  const { accounts, token } = await testAccounts({ name: 'Mochi' });
  const app = createApp({
    ai,
    classifier: new PlaceholderMessageClassifier(),
    historyLimit: 20,
    classifierTimeoutMs: 200,
    crisisDefaultLocale: 'id',
    includeUnverifiedCrisisContacts: true,
    accounts,
  });
  return (message: string, key?: string) =>
    app.request('/api/chat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        ...(key ? { 'Idempotency-Key': key } : {}),
      },
      body: JSON.stringify({ message, character: { name: 'Mochi' }, history: [] }),
    });
}

describe('Idempotency-Key', () => {
  it('a retry after completion gets the stored reply, no new generation', async () => {
    const ai = new CountingAI();
    const post = await setup(ai);
    const first = await (await post('hi', 'req_aaaaaaaa')).json();
    const second = await post('hi', 'req_aaaaaaaa');
    assert.equal((await second.json()).data.reply, first.data.reply);
    assert.equal(second.headers.get('Idempotent-Replayed'), 'true');
    assert.equal(ai.calls, 1);
  });

  it('a retry while the first is still running does not start another generation', async () => {
    const ai = new CountingAI();
    ai.hold();
    const post = await setup(ai);
    const a = post('hi', 'req_bbbbbbbb');
    const b = post('hi', 'req_bbbbbbbb');
    await new Promise((r) => setTimeout(r, 20));
    ai.release();
    const [ra, rb] = await Promise.all([a, b].map(async (p) => (await p).json()));
    assert.equal(ra.data.reply, rb.data.reply);
    assert.equal(ai.calls, 1);
  });

  it('failures are not stored: the retry generates again', async () => {
    const ai = new CountingAI(true);
    const post = await setup(ai);
    assert.equal((await post('hi', 'req_cccccccc')).status, 504);
    const retry = await post('hi', 'req_cccccccc');
    assert.equal(retry.status, 200);
    assert.equal(ai.calls, 2);
  });

  it('different keys are independent submissions', async () => {
    const ai = new CountingAI();
    const post = await setup(ai);
    await post('hi', 'req_dddddddd');
    await post('hi', 'req_eeeeeeee');
    assert.equal(ai.calls, 2);
  });

  it('same key with a different body is rejected (409)', async () => {
    const ai = new CountingAI();
    const post = await setup(ai);
    await post('hi', 'req_ffffffff');
    const res = await post('something else', 'req_ffffffff');
    assert.equal(res.status, 409);
    assert.equal((await res.json()).error.code, 'IDEMPOTENCY_KEY_REUSED');
    assert.equal(ai.calls, 1);
  });

  it('no key: behaves as before; malformed key: 400', async () => {
    const ai = new CountingAI();
    const post = await setup(ai);
    await post('hi');
    await post('hi');
    assert.equal(ai.calls, 2);
    assert.equal((await post('hi', 'bad key!')).status, 400);
    assert.equal(ai.calls, 2);
  });
});
