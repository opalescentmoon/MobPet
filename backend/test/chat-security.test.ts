// Security & request limits:
// 1. 1 MB request body size limit (413 PAYLOAD_TOO_LARGE)
// 2. Authorization required on POST /api/chat (401 UNAUTHORIZED / 503 without DB)
// 3. Per-user chat rate limit: max 5 requests per 1 minute (429 TOO_MANY_REQUESTS)
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createApp } from '../src/app.js';
import { DEFAULT_MAX_BODY_BYTES } from '../src/middleware/body-limit.js';
import { PlaceholderMessageClassifier } from '../src/services/message-classifier.service.js';
import { accountApp, RecordingAI } from './support/account-app.js';

const ONE_MB = 1024 * 1024;

function jsonBodyOfExactByteSize(targetBytes: number): string {
  const prefix = '{"message":"hi","history":[],"pad":"';
  const suffix = '"}';
  const padLen = targetBytes - Buffer.byteLength(prefix) - Buffer.byteLength(suffix);
  assert.ok(padLen >= 0, 'targetBytes must be large enough for JSON wrapper');
  const body = `${prefix}${'a'.repeat(padLen)}${suffix}`;
  assert.equal(Buffer.byteLength(body), targetBytes);
  return body;
}

describe('Request body size limit (1 MB)', () => {
  it('defaults to 1 MiB (1,048,576 bytes)', () => {
    assert.equal(DEFAULT_MAX_BODY_BYTES, ONE_MB);
  });

  it('allows a request body of exactly 1 MB', async () => {
    const t = accountApp();
    const { token } = await t.signUp();
    const body = jsonBodyOfExactByteSize(ONE_MB);

    const res = await t.app.request('/api/chat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body,
    });
    assert.equal(res.status, 200);
    assert.equal(t.ai.contexts.length, 1);
  });

  it('rejects a request body of 1 MB + 1 byte with 413 PAYLOAD_TOO_LARGE', async () => {
    const t = accountApp();
    const { token } = await t.signUp();
    const body = jsonBodyOfExactByteSize(ONE_MB + 1);

    const res = await t.app.request('/api/chat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body,
    });
    assert.equal(res.status, 413);
    assert.ok(res.headers.get('x-request-id'));
    const json = await res.json();
    assert.equal(json.ok, false);
    assert.equal(json.error.code, 'PAYLOAD_TOO_LARGE');
    assert.equal(t.ai.contexts.length, 0);
  });

  it('rejects immediately when Content-Length exceeds 1 MB', async () => {
    const t = accountApp();
    const { token } = await t.signUp();

    const res = await t.app.request('/api/chat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': String(ONE_MB + 100),
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ message: 'hi', history: [] }),
    });
    assert.equal(res.status, 413);
    assert.equal((await res.json()).error.code, 'PAYLOAD_TOO_LARGE');
    assert.equal(t.ai.contexts.length, 0);
  });

  it('rejects oversized body even if Content-Length is spoofed small or invalid', async () => {
    const t = accountApp();
    const { token } = await t.signUp();
    const oversized = jsonBodyOfExactByteSize(ONE_MB + 1);

    for (const badHeader of ['10', 'not-a-number']) {
      const res = await t.app.request('/api/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': badHeader,
          Authorization: `Bearer ${token}`,
        },
        body: oversized,
      });
      assert.equal(res.status, 413, `Content-Length=${badHeader}`);
      assert.equal((await res.json()).error.code, 'PAYLOAD_TOO_LARGE');
    }
    assert.equal(t.ai.contexts.length, 0);
  });

  it('enforces the 1 MB limit across non-chat endpoints as well', async () => {
    const t = accountApp();
    const oversized = `{"identifier":"bun","password":"x","pad":"${'a'.repeat(ONE_MB)}"}`;
    const res = await t.app.request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: oversized,
    });
    assert.equal(res.status, 413);
    assert.equal((await res.json()).error.code, 'PAYLOAD_TOO_LARGE');
  });
});

describe('POST /api/chat authorization', () => {
  it('rejects requests with no Authorization header (401 UNAUTHORIZED)', async () => {
    const t = accountApp();
    const res = await t.call('POST', '/api/chat', { message: 'hi', character: { name: 'Mochi' }, history: [] });
    assert.equal(res.status, 401);
    assert.equal(res.json.error.code, 'UNAUTHORIZED');
    assert.ok(res.headers.get('x-request-id'));
    assert.equal(t.ai.contexts.length, 0);
  });

  it('rejects malformed, unknown, revoked, and expired tokens (401)', async () => {
    const t = accountApp();
    const { token } = await t.signUp();

    for (const header of ['Basic abc123', 'Bearer', 'Bearer   ', 'Bearer invalid-token-that-does-not-exist']) {
      const res = await t.call('POST', '/api/chat', { message: 'hi', history: [] }, undefined, { Authorization: header });
      assert.equal(res.status, 401, header);
      assert.equal(res.json.error.code, 'UNAUTHORIZED');
    }

    // Revoked via logout
    await t.call('POST', '/api/auth/logout', undefined, token);
    const revoked = await t.call('POST', '/api/chat', { message: 'hi', history: [] }, token);
    assert.equal(revoked.status, 401);

    // Expired session
    const second = await t.signUp();
    t.clock.now = new Date(t.clock.now.getTime() + 31 * 24 * 60 * 60 * 1000);
    const expired = await t.call('POST', '/api/chat', { message: 'hi', history: [] }, second.token);
    assert.equal(expired.status, 401);
    assert.equal(t.ai.contexts.length, 0);
  });

  it('allows requests with a valid Bearer session token', async () => {
    const t = accountApp();
    const { token } = await t.signUp();
    const res = await t.call('POST', '/api/chat', { message: 'hi', history: [] }, token);
    assert.equal(res.status, 200);
    assert.equal(res.json.ok, true);
    assert.equal(t.ai.contexts.length, 1);
  });

  it('answers 503 SERVICE_UNAVAILABLE when accounts/database are not configured', async () => {
    const app = createApp({
      ai: new RecordingAI(),
      classifier: new PlaceholderMessageClassifier(),
      historyLimit: 20,
      classifierTimeoutMs: 200,
      crisisDefaultLocale: 'id',
      includeUnverifiedCrisisContacts: true,
    });
    const res = await app.request('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'hi', history: [] }),
    });
    assert.equal(res.status, 503);
    assert.equal((await res.json()).error.code, 'SERVICE_UNAVAILABLE');
  });
});

describe('POST /api/chat rate limit (5 requests per 1 minute)', () => {
  const sendChat = (t: ReturnType<typeof accountApp>, token: string, message = 'hi') =>
    t.call('POST', '/api/chat', { message, history: [] }, token);

  it('allows 5 requests within 1 minute and rejects the 6th with 429 TOO_MANY_REQUESTS', async () => {
    const t = accountApp();
    const { token } = await t.signUp();

    for (let i = 1; i <= 5; i++) {
      const res = await sendChat(t, token, `msg ${i}`);
      assert.equal(res.status, 200, `request #${i} should succeed`);
      assert.equal(res.headers.get('x-ratelimit-limit'), '5');
      assert.equal(res.headers.get('x-ratelimit-remaining'), String(5 - i));
    }

    const blocked = await sendChat(t, token, 'msg 6');
    assert.equal(blocked.status, 429);
    assert.equal(blocked.json.ok, false);
    assert.equal(blocked.json.error.code, 'TOO_MANY_REQUESTS');
    assert.equal(blocked.headers.get('retry-after'), '60');
    assert.equal(blocked.headers.get('x-ratelimit-limit'), '5');
    assert.equal(blocked.headers.get('x-ratelimit-remaining'), '0');
    assert.ok(blocked.headers.get('x-request-id'));
    assert.equal(t.ai.contexts.length, 5, '6th request must never reach the AI');
  });

  it('uses a sliding 1-minute window and computes exact Retry-After', async () => {
    const t = accountApp();
    const { token } = await t.signUp();

    // Send 5 messages 10 seconds apart: t = 0, 10, 20, 30, 40s.
    for (let i = 0; i < 5; i++) {
      assert.equal((await sendChat(t, token, `m${i}`)).status, 200);
      if (i < 4) t.clock.now = new Date(t.clock.now.getTime() + 10_000);
    }

    // At t = 45s, 6th request is rejected; oldest (t = 0s) expires in 15s.
    t.clock.now = new Date(t.clock.now.getTime() + 5_000);
    const blocked1 = await sendChat(t, token, 'too-soon');
    assert.equal(blocked1.status, 429);
    assert.equal(blocked1.headers.get('retry-after'), '15');

    // Rejected requests do not extend the window: at t = 60s, t = 0s expired, so 1 slot opens.
    t.clock.now = new Date(t.clock.now.getTime() + 15_000);
    const allowed = await sendChat(t, token, 'now-allowed');
    assert.equal(allowed.status, 200);
    assert.equal(allowed.headers.get('x-ratelimit-remaining'), '0');

    // Immediately sending another is blocked until t = 10s + 60s = 70s (10s left).
    const blocked2 = await sendChat(t, token, 'too-soon-again');
    assert.equal(blocked2.status, 429);
    assert.equal(blocked2.headers.get('retry-after'), '10');
  });

  it('is isolated per user and shared across sessions of the same user', async () => {
    const t = accountApp();
    const alice = await t.signUp({ username: 'alice', email: 'alice@example.com' });
    const bob = await t.signUp({ username: 'bob', email: 'bob@example.com' });
    const aliceSecondDevice = (
      await t.call('POST', '/api/auth/login', { identifier: 'alice', password: 'secret123' })
    ).json.data.token as string;

    // Alice uses 3 on device 1 and 2 on device 2 -> hits 5/min limit.
    for (let i = 0; i < 3; i++) assert.equal((await sendChat(t, alice.token)).status, 200);
    for (let i = 0; i < 2; i++) assert.equal((await sendChat(t, aliceSecondDevice)).status, 200);
    assert.equal((await sendChat(t, alice.token)).status, 429);
    assert.equal((await sendChat(t, aliceSecondDevice)).status, 429);

    // Bob is completely unaffected.
    assert.equal((await sendChat(t, bob.token)).status, 200);
  });

  it('unauthorized (401) and oversized (413) requests do not consume a user rate-limit slot', async () => {
    const t = accountApp();
    const { token } = await t.signUp();

    // 10 unauthenticated requests and 2 oversized requests
    for (let i = 0; i < 10; i++) {
      assert.equal((await t.call('POST', '/api/chat', { message: 'hi', history: [] })).status, 401);
    }
    const oversized = jsonBodyOfExactByteSize(ONE_MB + 1);
    for (let i = 0; i < 2; i++) {
      const res = await t.app.request('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: oversized,
      });
      assert.equal(res.status, 413);
    }

    // All 5 legitimate requests still succeed.
    for (let i = 0; i < 5; i++) {
      assert.equal((await sendChat(t, token, `ok ${i}`)).status, 200);
    }
    assert.equal((await sendChat(t, token, 'sixth')).status, 429);
  });
});
