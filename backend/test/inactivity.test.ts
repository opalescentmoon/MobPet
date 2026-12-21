// The 3-day inactivity notification: who gets one, when, how often, and that
// no AI model is involved.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { INACTIVITY_MESSAGES, pickInactivityMessage } from '../src/config/inactivity-messages.js';
import { interpretFcmResponse } from '../src/services/notifications/fcm-push-sender.js';
import { InactivityNotifier } from '../src/services/notifications/inactivity-notifier.js';
import type { PushMessage, PushResult, PushSender } from '../src/services/notifications/push-sender.js';
import { accountApp } from './support/account-app.js';

const HOUR = 60 * 60 * 1000;

class FakePush implements PushSender {
  enabled = true;
  sent: PushMessage[] = [];
  outcome: (token: string) => PushResult = () => ({ status: 'sent' });
  async send(message: PushMessage) {
    const result = this.outcome(message.token);
    if (result.status === 'sent') this.sent.push(message);
    return result;
  }
}

/** A user who chatted at `t.clock.now`, has a device, and a notifier over the same repo. */
async function setup(options: { random?: () => number } = {}) {
  const t = accountApp();
  const push = new FakePush();
  const user = await t.signUp();
  await t.call('PUT', '/api/me/push-token', { token: 'device-1', platform: 'android' }, user.token);
  await t.call('POST', '/api/chat', { message: 'hi', history: [] }, user.token);
  const notifier = new InactivityNotifier(t.repo, push, { now: () => t.clock.now, random: options.random ?? (() => 0) });
  const advance = (ms: number) => {
    t.clock.now = new Date(t.clock.now.getTime() + ms);
  };
  return { t, push, user, notifier, advance };
}

describe('InactivityNotifier', () => {
  it('nothing before 72 hours; one notification after', async () => {
    const { push, notifier, advance } = await setup();
    advance(71 * HOUR);
    assert.equal((await notifier.runOnce()).notified, 0);
    assert.equal(push.sent.length, 0);
    advance(1 * HOUR + 1);
    assert.equal((await notifier.runOnce()).notified, 1);
    assert.equal(push.sent.length, 1);
  });

  it("uses the character's name as the title and a template as the body", async () => {
    const { t, push, user, notifier, advance } = await setup({ random: () => 0.999 });
    await t.call('PATCH', '/api/me/character', { name: 'Pudding' }, user.token);
    advance(73 * HOUR);
    await notifier.runOnce();
    assert.deepEqual(push.sent[0], {
      token: 'device-1',
      title: 'Pudding',
      body: INACTIVITY_MESSAGES.at(-1),
      data: { type: 'inactivity', route: 'chat' },
    });
  });

  it('sends at most one per quiet period, however often it runs', async () => {
    const { push, notifier, advance } = await setup();
    advance(73 * HOUR);
    await notifier.runOnce();
    advance(24 * HOUR);
    await notifier.runOnce();
    advance(24 * HOUR);
    await Promise.all([notifier.runOnce(), notifier.runOnce()]);
    assert.equal(push.sent.length, 1);
  });

  it('two notifiers (two servers) cannot both send for the same quiet period', async () => {
    const { t, push, notifier, advance } = await setup();
    const second = new InactivityNotifier(t.repo, push, { now: () => t.clock.now });
    advance(73 * HOUR);
    await Promise.all([notifier.runOnce(), second.runOnce()]);
    assert.equal(push.sent.length, 1);
  });

  it('a new message resets the clock and allows a new notification later', async () => {
    const { t, push, user, notifier, advance } = await setup();
    advance(73 * HOUR);
    await notifier.runOnce();
    advance(1 * HOUR);
    await t.call('POST', '/api/chat', { message: "I'm back", history: [] }, user.token);
    advance(48 * HOUR);
    await notifier.runOnce();
    assert.equal(push.sent.length, 1, 'only 48h since the new message');
    advance(25 * HOUR);
    await notifier.runOnce();
    assert.equal(push.sent.length, 2);
  });

  it('a user who comes back before the run is not notified', async () => {
    const { t, push, user, notifier, advance } = await setup();
    advance(80 * HOUR);
    await t.call('POST', '/api/chat', { message: 'hi again', history: [] }, user.token);
    await notifier.runOnce();
    assert.equal(push.sent.length, 0);
  });

  it('activity between finding and claiming a user cancels the send', async () => {
    const { t, push, user, advance } = await setup();
    advance(73 * HOUR);
    const repo = t.repo;
    const racing = Object.create(repo) as typeof repo;
    racing.listPushTokens = async (userId: string) => {
      await t.call('POST', '/api/chat', { message: 'just in time', history: [] }, user.token);
      return repo.listPushTokens(userId);
    };
    const result = await new InactivityNotifier(racing, push, { now: () => t.clock.now }).runOnce();
    assert.equal(result.skippedClaim, 1);
    assert.equal(push.sent.length, 0);
  });

  it('respects the notification preference, including after a claim was queued', async () => {
    const { t, push, user, notifier, advance } = await setup();
    await t.call('PATCH', '/api/me/settings', { notificationsEnabled: false }, user.token);
    advance(100 * HOUR);
    await notifier.runOnce();
    assert.equal(push.sent.length, 0);

    // Turned off between the sweep's query and its claim.
    await t.call('PATCH', '/api/me/settings', { notificationsEnabled: true }, user.token);
    const repo = t.repo;
    const racing = Object.create(repo) as typeof repo;
    racing.listPushTokens = async (userId: string) => {
      await t.call('PATCH', '/api/me/settings', { notificationsEnabled: false }, user.token);
      return repo.listPushTokens(userId);
    };
    await new InactivityNotifier(racing, push, { now: () => t.clock.now }).runOnce();
    assert.equal(push.sent.length, 0);
  });

  it('skips users without a device, and notifies them once they register one', async () => {
    const t = accountApp();
    const push = new FakePush();
    const user = await t.signUp();
    await t.call('POST', '/api/chat', { message: 'hi', history: [] }, user.token);
    const notifier = new InactivityNotifier(t.repo, push, { now: () => t.clock.now });
    t.clock.now = new Date(t.clock.now.getTime() + 73 * HOUR);
    assert.equal((await notifier.runOnce()).skippedNoDevice, 1);
    await t.call('PUT', '/api/me/push-token', { token: 'late-device', platform: 'android' }, user.token);
    assert.equal((await notifier.runOnce()).notified, 1);
  });

  it('a user who never chatted is not notified', async () => {
    const t = accountApp();
    const push = new FakePush();
    const user = await t.signUp();
    await t.call('PUT', '/api/me/push-token', { token: 'd', platform: 'android' }, user.token);
    t.clock.now = new Date(t.clock.now.getTime() + 1000 * HOUR);
    await new InactivityNotifier(t.repo, push, { now: () => t.clock.now }).runOnce();
    assert.equal(push.sent.length, 0);
  });

  it('a temporary delivery failure releases the claim so a later run retries', async () => {
    const { push, notifier, advance } = await setup();
    advance(73 * HOUR);
    push.outcome = () => ({ status: 'failed', reason: 'fcm 503' });
    assert.equal((await notifier.runOnce()).failed, 1);
    push.outcome = () => ({ status: 'sent' });
    assert.equal((await notifier.runOnce()).notified, 1);
    assert.equal((await notifier.runOnce()).notified, 0, 'and then not again');
  });

  it('removes dead tokens and still notifies the other devices', async () => {
    const { t, push, user, notifier, advance } = await setup();
    await t.call('PUT', '/api/me/push-token', { token: 'dead', platform: 'android' }, user.token);
    push.outcome = (token) => (token === 'dead' ? { status: 'invalid_token' } : { status: 'sent' });
    advance(73 * HOUR);
    const result = await notifier.runOnce();
    assert.equal(result.removedTokens, 1);
    assert.equal(result.notified, 1);
    assert.deepEqual(await t.repo.listPushTokens(user.userId), ['device-1']);
  });

  it('does nothing at all when push is not configured', async () => {
    const { t, push, advance } = await setup();
    push.enabled = false;
    advance(73 * HOUR);
    const result = await new InactivityNotifier(t.repo, push, { now: () => t.clock.now }).runOnce();
    assert.equal(result.notified + result.failed + result.skippedClaim, 0);
    assert.equal(t.repo.settings.values().next().value!.inactivityNotifiedAt, null, 'nothing claimed');
  });

  it('never calls the AI: no AI dependency, no AI imports, no AI requests', async () => {
    const { t, notifier, advance } = await setup();
    const aiCallsBefore = t.ai.contexts.length;
    advance(73 * HOUR);
    await notifier.runOnce();
    assert.equal(t.ai.contexts.length, aiCallsBefore);
    for (const file of ['../src/services/notifications/inactivity-notifier.ts', '../src/config/inactivity-messages.ts']) {
      const source = readFileSync(new URL(file, import.meta.url), 'utf8');
      assert.doesNotMatch(source, /from '[^']*(\/ai\/|gemma|genai|chat\.service)/, file);
      assert.doesNotMatch(source, /@google\/genai|generateReply/, file);
    }
  });
});

describe('inactivity message templates', () => {
  it('pickInactivityMessage covers every template and stays in range', () => {
    const seen = new Set<string>();
    for (let i = 0; i < INACTIVITY_MESSAGES.length; i++) {
      seen.add(pickInactivityMessage(() => (i + 0.5) / INACTIVITY_MESSAGES.length));
    }
    assert.equal(seen.size, INACTIVITY_MESSAGES.length);
    assert.equal(pickInactivityMessage(() => 0), INACTIVITY_MESSAGES[0]);
    assert.equal(pickInactivityMessage(() => 0.9999999), INACTIVITY_MESSAGES.at(-1));
  });

  it('uses Math.random by default and returns a template', () => {
    for (let i = 0; i < 50; i++) assert.ok(INACTIVITY_MESSAGES.includes(pickInactivityMessage()));
  });

  it('templates are short enough for a lock screen', () => {
    for (const m of INACTIVITY_MESSAGES) assert.ok(m.length > 0 && m.length <= 80, m);
  });
});

describe('FCM response handling', () => {
  it('maps success, dead tokens and temporary failures', () => {
    assert.deepEqual(interpretFcmResponse(200, '{"name":"projects/x/messages/1"}'), { status: 'sent' });
    const unregistered = JSON.stringify({
      error: { status: 'NOT_FOUND', details: [{ '@type': 'type.googleapis.com/google.firebase.fcm.v1.FcmError', errorCode: 'UNREGISTERED' }] },
    });
    assert.deepEqual(interpretFcmResponse(404, unregistered), { status: 'invalid_token' });
    const badToken = JSON.stringify({ error: { status: 'INVALID_ARGUMENT', message: 'The registration token is not a valid FCM registration token' } });
    assert.deepEqual(interpretFcmResponse(400, badToken), { status: 'invalid_token' });
    assert.equal(interpretFcmResponse(503, '{"error":{"status":"UNAVAILABLE"}}').status, 'failed');
    assert.equal(interpretFcmResponse(429, '').status, 'failed');
    assert.equal(interpretFcmResponse(401, 'not json').status, 'failed');
  });
});
