// Accounts: register, sign in, sign out, change email, change password,
// delete account, and that sessions stop working when they should.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createApp } from '../src/app.js';
import { hashPassword, verifyPassword } from '../src/services/auth/password.js';
import { LoginThrottle } from '../src/services/auth/login-throttle.js';
import { PlaceholderMessageClassifier } from '../src/services/message-classifier.service.js';
import { accountApp, RecordingAI, TEST_HASH_COST } from './support/account-app.js';

describe('password hashing', () => {
  it('verifies the right password, rejects others, never stores the plain text', async () => {
    const hash = await hashPassword('secret123', TEST_HASH_COST);
    assert.match(hash, /^scrypt\$1024\$8\$1\$[\w-]+\$[\w-]+$/);
    assert.ok(!hash.includes('secret123'));
    assert.equal(await verifyPassword('secret123', hash), true);
    assert.equal(await verifyPassword('secret124', hash), false);
    assert.equal(await verifyPassword('secret123', 'not-a-hash'), false);
  });

  it('salts every hash', async () => {
    assert.notEqual(await hashPassword('same', TEST_HASH_COST), await hashPassword('same', TEST_HASH_COST));
  });
});

describe('POST /api/auth/register and /login', () => {
  it('registers, stores lower-case username and email, and creates Mochi as the active character', async () => {
    const t = accountApp();
    const res = await t.call('POST', '/api/auth/register', { username: 'Bunny', email: 'Bun@Example.COM', password: 'secret123' });
    assert.equal(res.status, 201);
    assert.equal(res.json.data.user.username, 'bunny');
    assert.equal(res.json.data.user.email, 'bun@example.com');
    assert.ok(res.json.data.token.length >= 40);
    const stored = [...t.repo.users.values()][0]!;
    assert.notEqual(stored.passwordHash, 'secret123');
    const character = await t.call('GET', '/api/me/character', undefined, res.json.data.token);
    assert.equal(character.json.data.name, 'Mochi');
  });

  it('stores only a hash of the session token', async () => {
    const t = accountApp();
    const { token } = await t.signUp();
    const session = [...t.repo.sessions.values()][0]!;
    assert.notEqual(session.tokenHash, token);
    assert.match(session.tokenHash, /^[0-9a-f]{64}$/);
  });

  it('refuses a taken username or email with 409', async () => {
    const t = accountApp();
    await t.signUp({ username: 'taken', email: 'taken@example.com' });
    const u = await t.call('POST', '/api/auth/register', { username: 'TAKEN', email: 'x@example.com', password: 'secret123' });
    assert.equal(u.status, 409);
    assert.equal(u.json.error.code, 'USERNAME_TAKEN');
    const e = await t.call('POST', '/api/auth/register', { username: 'other', email: 'Taken@Example.com', password: 'secret123' });
    assert.equal(e.json.error.code, 'EMAIL_TAKEN');
  });

  it('validates username, email and password server-side', async () => {
    const t = accountApp();
    const res = await t.call('POST', '/api/auth/register', { username: 'a@b', email: 'nope', password: 'short' });
    assert.equal(res.status, 400);
    const paths = [...new Set(res.json.error.details.map((d: { path: string }) => d.path))].sort();
    assert.deepEqual(paths, ['email', 'password', 'username']);
  });

  it('signs in by username or email, case-insensitively', async () => {
    const t = accountApp();
    await t.signUp({ username: 'bun', email: 'bun@example.com' });
    for (const identifier of ['bun', 'BUN', 'Bun@Example.com']) {
      const res = await t.call('POST', '/api/auth/login', { identifier, password: 'secret123' });
      assert.equal(res.status, 200, identifier);
    }
  });

  it('gives the same answer for a wrong password and an unknown user', async () => {
    const t = accountApp();
    await t.signUp({ username: 'bun' });
    const wrong = await t.call('POST', '/api/auth/login', { identifier: 'bun', password: 'nope1234' });
    const unknown = await t.call('POST', '/api/auth/login', { identifier: 'ghost', password: 'nope1234' });
    assert.equal(wrong.status, 401);
    assert.deepEqual(wrong.json, unknown.json);
  });

  it('throttles repeated wrong passwords with a growing wait', async () => {
    const t = accountApp();
    await t.signUp({ username: 'bun' });
    for (let i = 0; i < 6; i++) await t.call('POST', '/api/auth/login', { identifier: 'bun', password: 'wrong123' });
    const locked = await t.call('POST', '/api/auth/login', { identifier: 'bun', password: 'secret123' });
    assert.equal(locked.status, 429);
    assert.equal(locked.json.error.code, 'TOO_MANY_ATTEMPTS');
    assert.equal(locked.headers.get('Retry-After'), '30');
    t.clock.now = new Date(t.clock.now.getTime() + 31_000);
    assert.equal((await t.call('POST', '/api/auth/login', { identifier: 'bun', password: 'secret123' })).status, 200);
  });

  it('LoginThrottle doubles the lock and caps it', () => {
    let now = 0;
    const throttle = new LoginThrottle({ now: () => now, maxLockMs: 60_000 });
    for (let i = 0; i < 5; i++) throttle.recordFailure('k');
    assert.equal(throttle.retryAfterS('k'), 0);
    throttle.recordFailure('k');
    assert.equal(throttle.retryAfterS('k'), 30);
    throttle.recordFailure('k');
    assert.equal(throttle.retryAfterS('k'), 60);
    throttle.recordFailure('k');
    assert.equal(throttle.retryAfterS('k'), 60, 'capped');
    throttle.reset('k');
    assert.equal(throttle.retryAfterS('k'), 0);
    now += 1;
  });
});

describe('sessions', () => {
  it('a protected route needs a valid bearer token', async () => {
    const t = accountApp();
    assert.equal((await t.call('GET', '/api/me/settings')).status, 401);
    assert.equal((await t.call('GET', '/api/me/settings', undefined, 'garbage-token-garbage-token')).status, 401);
    const bad = await t.call('GET', '/api/me/settings', undefined, undefined, { Authorization: 'Basic abc' });
    assert.equal(bad.status, 401);
    assert.equal(bad.json.error.code, 'UNAUTHORIZED');
  });

  it('sign out revokes the session and removes its push token', async () => {
    const t = accountApp();
    const { token } = await t.signUp();
    await t.call('PUT', '/api/me/push-token', { token: 'device-a', platform: 'android' }, token);
    assert.equal(t.repo.devices.size, 1);
    assert.equal((await t.call('POST', '/api/auth/logout', undefined, token)).status, 200);
    assert.equal((await t.call('GET', '/api/me', undefined, token)).status, 401);
    assert.equal(t.repo.devices.size, 0);
  });

  it('an expired session is refused', async () => {
    const t = accountApp();
    const { token } = await t.signUp();
    t.clock.now = new Date(t.clock.now.getTime() + 31 * 24 * 60 * 60 * 1000);
    assert.equal((await t.call('GET', '/api/me', undefined, token)).status, 401);
  });

  it('without the database, account routes answer 503 instead of pretending', async () => {
    const app = createApp({
      ai: new RecordingAI(),
      classifier: new PlaceholderMessageClassifier(),
      historyLimit: 20,
      classifierTimeoutMs: 500,
      crisisDefaultLocale: 'id',
      includeUnverifiedCrisisContacts: true,
    });
    for (const path of ['/api/auth/login', '/api/me/settings', '/api/account/password', '/api/chat']) {
      const res = await app.request(path, { method: 'POST' });
      assert.equal(res.status, 503, path);
      assert.equal((await res.json()).error.code, 'SERVICE_UNAVAILABLE');
    }
  });
});

describe('POST /api/account/email', () => {
  it('changes the email after checking the current password, stored lower-case and unverified', async () => {
    const t = accountApp();
    const { token } = await t.signUp();
    const res = await t.call('POST', '/api/account/email', { newEmail: 'New@Example.com', currentPassword: 'secret123' }, token);
    assert.equal(res.status, 200);
    assert.equal(res.json.data.user.email, 'new@example.com');
    assert.equal(res.json.data.emailVerified, false);
    assert.equal((await t.call('POST', '/api/auth/login', { identifier: 'new@example.com', password: 'secret123' })).status, 200);
  });

  it('refuses a wrong password, a duplicate and an invalid address', async () => {
    const t = accountApp();
    await t.signUp({ email: 'taken@example.com' });
    const { token } = await t.signUp();
    const wrong = await t.call('POST', '/api/account/email', { newEmail: 'a@example.com', currentPassword: 'nope' }, token);
    assert.equal(wrong.status, 403);
    assert.equal(wrong.json.error.code, 'WRONG_PASSWORD');
    const dup = await t.call('POST', '/api/account/email', { newEmail: 'TAKEN@example.com', currentPassword: 'secret123' }, token);
    assert.equal(dup.status, 409);
    assert.equal(dup.json.error.code, 'EMAIL_TAKEN');
    const invalid = await t.call('POST', '/api/account/email', { newEmail: 'no-at-sign', currentPassword: 'secret123' }, token);
    assert.equal(invalid.status, 400);
  });
});

describe('POST /api/account/password', () => {
  it('changes the password, ends every session and returns a new one for this device', async () => {
    const t = accountApp();
    const { token, username } = await t.signUp();
    const other = (await t.call('POST', '/api/auth/login', { identifier: username, password: 'secret123' })).json.data.token;
    await t.call('PUT', '/api/me/push-token', { token: 'this-device', platform: 'android' }, token);
    await t.call('PUT', '/api/me/push-token', { token: 'other-device', platform: 'android' }, other);

    const res = await t.call(
      'POST',
      '/api/account/password',
      { currentPassword: 'secret123', newPassword: 'newpass456', confirmNewPassword: 'newpass456' },
      token,
    );
    assert.equal(res.status, 200);
    const fresh = res.json.data.token;

    assert.equal((await t.call('GET', '/api/me', undefined, token)).status, 401, 'old session of this device');
    assert.equal((await t.call('GET', '/api/me', undefined, other)).status, 401, 'other device');
    assert.equal((await t.call('GET', '/api/me', undefined, fresh)).status, 200);
    assert.deepEqual([...t.repo.devices.keys()], ['this-device'], 'this device keeps its push token');

    assert.equal((await t.call('POST', '/api/auth/login', { identifier: username, password: 'secret123' })).status, 401);
    assert.equal((await t.call('POST', '/api/auth/login', { identifier: username, password: 'newpass456' })).status, 200);
    const stored = [...t.repo.users.values()][0]!.passwordHash;
    assert.ok(stored.startsWith('scrypt$') && !stored.includes('newpass456'));
  });

  it('checks the current password, the confirmation and the strength rules', async () => {
    const t = accountApp();
    const { token } = await t.signUp();
    const post = (body: object) => t.call('POST', '/api/account/password', body, token);
    assert.equal((await post({ currentPassword: 'wrong', newPassword: 'newpass456', confirmNewPassword: 'newpass456' })).json.error.code, 'WRONG_PASSWORD');
    const mismatch = await post({ currentPassword: 'secret123', newPassword: 'newpass456', confirmNewPassword: 'newpass457' });
    assert.equal(mismatch.status, 400);
    assert.equal(mismatch.json.error.details[0].path, 'confirmNewPassword');
    assert.equal((await post({ currentPassword: 'secret123', newPassword: 'short', confirmNewPassword: 'short' })).status, 400);
    assert.equal((await post({ currentPassword: 'secret123', newPassword: 'secret123', confirmNewPassword: 'secret123' })).status, 400);
    assert.equal((await t.call('GET', '/api/me', undefined, token)).status, 200, 'nothing changed');
  });
});

describe('POST /api/account/delete', () => {
  it('needs the typed confirmation and the password', async () => {
    const t = accountApp();
    const { token } = await t.signUp();
    assert.equal((await t.call('POST', '/api/account/delete', { password: 'secret123' }, token)).status, 400);
    assert.equal((await t.call('POST', '/api/account/delete', { password: 'secret123', confirmation: 'delete' }, token)).status, 400);
    assert.equal((await t.call('POST', '/api/account/delete', { password: 'wrong', confirmation: 'DELETE' }, token)).status, 403);
    assert.equal((await t.call('GET', '/api/me', undefined, token)).status, 200, 'still there');
  });

  it('soft-deletes: sessions end, sign-in fails, push tokens go, content is kept', async () => {
    const t = accountApp();
    const { token, userId, username } = await t.signUp();
    const other = (await t.call('POST', '/api/auth/login', { identifier: username, password: 'secret123' })).json.data.token;
    await t.call('PUT', '/api/me/push-token', { token: 'device', platform: 'android' }, token);

    const res = await t.call('POST', '/api/account/delete', { password: 'secret123', confirmation: 'DELETE' }, token);
    assert.equal(res.status, 200);

    assert.equal((await t.call('GET', '/api/me/character', undefined, token)).status, 401);
    assert.equal((await t.call('GET', '/api/me/character', undefined, other)).status, 401);
    assert.equal((await t.call('POST', '/api/auth/login', { identifier: username, password: 'secret123' })).status, 401);
    assert.equal(t.repo.devices.size, 0);
    assert.equal(t.repo.settings.get(userId)!.notificationEnabled, false);
    const user = t.repo.users.get(userId)!;
    assert.ok(user.deletedAt, 'marked deleted, not erased');
    assert.equal([...t.repo.characters.values()].filter((c) => c.ownerId === userId).length, 1, 'character kept');
  });

  it("does not touch another user's account", async () => {
    const t = accountApp();
    const a = await t.signUp();
    const b = await t.signUp();
    await t.call('POST', '/api/account/delete', { password: 'secret123', confirmation: 'DELETE' }, a.token);
    assert.equal((await t.call('GET', '/api/me', undefined, b.token)).status, 200);
  });
});

describe('account and push configuration', () => {
  it('empty FCM variables mean "not configured", and defaults are sane', async () => {
    const { loadConfig } = await import('../src/config/env.js');
    const config = loadConfig({ GEMINI_API_KEY: 'k', FCM_SERVICE_ACCOUNT_FILE: '', FCM_SERVICE_ACCOUNT_JSON: '' });
    assert.equal(config.FCM_SERVICE_ACCOUNT_FILE, undefined);
    assert.equal(config.FCM_SERVICE_ACCOUNT_JSON, undefined);
    assert.equal(config.SESSION_TTL_DAYS, 30);
    assert.equal(config.INACTIVITY_CHECK_INTERVAL_MS, 15 * 60_000);
  });

  it('a bad service account is reported without echoing its content', async () => {
    const { loadServiceAccount } = await import('../src/services/notifications/fcm-push-sender.js');
    assert.throws(() => loadServiceAccount({ json: '{"private_key":"SECRET-KEY"}' }), (e: Error) => !e.message.includes('SECRET-KEY'));
    assert.throws(() => loadServiceAccount({ json: 'not json SECRET' }), (e: Error) => !e.message.includes('SECRET'));
  });
});
