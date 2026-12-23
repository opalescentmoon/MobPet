import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { accountApp } from './support/account-app.js';

const HISTORY = '/api/me/character/messages';

describe('Chat history', () => {
  const chat = (t: ReturnType<typeof accountApp>, token: string, message: string, headers: Record<string, string> = {}) =>
    t.call('POST', '/api/chat', { message, history: [] }, token, headers);
  const history = async (t: ReturnType<typeof accountApp>, token: string) => {
    const res = await t.call('GET', HISTORY, undefined, token);
    assert.equal(res.status, 200, JSON.stringify(res.json));
    return res.json.data.messages as { id: string; role: string; content: string; createdAt: string }[];
  };

  it('is empty for a new account', async () => {
    const t = accountApp();
    const { token } = await t.signUp();
    assert.deepEqual(await history(t, token), []);
  });

  it('saves each message with its reply, oldest first', async () => {
    const t = accountApp();
    const { token } = await t.signUp();
    assert.equal((await chat(t, token, 'hello')).status, 200);
    assert.equal((await chat(t, token, 'how are you?')).status, 200);

    const messages = await history(t, token);
    assert.deepEqual(
      messages.map((m) => [m.role, m.content]),
      [
        ['user', 'hello'],
        ['assistant', 'Hi!'],
        ['user', 'how are you?'],
        ['assistant', 'Hi!'],
      ],
    );
    assert.ok(messages.every((m) => m.id && !Number.isNaN(Date.parse(m.createdAt))));
  });

  it('is still there after signing out and back in', async () => {
    const t = accountApp();
    const { token, username, password } = await t.signUp();
    await chat(t, token, 'remember me');
    assert.equal((await t.call('POST', '/api/auth/logout', undefined, token)).status, 200);
    assert.equal((await t.call('GET', HISTORY, undefined, token)).status, 401, 'the old session is gone');

    const login = await t.call('POST', '/api/auth/login', { identifier: username, password });
    assert.equal(login.status, 200, JSON.stringify(login.json));
    const messages = await history(t, login.json.data.token);
    assert.deepEqual(messages.map((m) => m.content), ['remember me', 'Hi!']);
  });

  it('a retried submission (same Idempotency-Key) is saved once', async () => {
    const t = accountApp();
    const { token } = await t.signUp();
    const key = { 'Idempotency-Key': 'submission_0001' };
    await chat(t, token, 'once', key);
    const retry = await chat(t, token, 'once', key);
    assert.equal(retry.headers.get('Idempotent-Replayed'), 'true');
    assert.equal((await history(t, token)).length, 2);
  });

  it('keeps the safety categories with the stored message, never the prompt', async () => {
    const t = accountApp();
    const { token, userId } = await t.signUp();
    await chat(t, token, 'I want to kill myself');
    const character = [...t.repo.characters.values()].find((c) => c.ownerId === userId)!;
    const [asked, reply] = t.repo.messages.get(character.id)!;
    assert.ok(asked!.safetyCategories.length > 0, 'the classification is stored');
    assert.equal(reply!.content, 'Hi!');
    assert.ok(!JSON.stringify(t.repo.messages.get(character.id)).includes('SAFETY BEHAVIOR'));
  });

  it('each account sees only its own chat', async () => {
    const t = accountApp();
    const a = await t.signUp();
    const b = await t.signUp();
    await chat(t, a.token, 'a secret');
    assert.deepEqual(await history(t, b.token), []);
    assert.equal((await history(t, a.token)).length, 2);
  });

  it('returns the latest 100 messages', async () => {
    const t = accountApp({ chatRateLimit: { maxRequests: 1000 } });
    const { token } = await t.signUp();
    for (let i = 1; i <= 55; i++) await chat(t, token, `message ${i}`);
    const messages = await history(t, token);
    assert.equal(messages.length, 100);
    assert.equal(messages[0]!.content, 'message 6', 'the oldest are left out');
    assert.equal(messages.at(-2)!.content, 'message 55');
  });

  it('needs a session', async () => {
    const t = accountApp();
    assert.equal((await t.call('GET', HISTORY)).status, 401);
  });

  it('a failed save still delivers the reply', async () => {
    const t = accountApp();
    const { token } = await t.signUp();
    t.repo.appendChatExchange = async () => {
      throw new Error('database down');
    };
    const res = await chat(t, token, 'hello');
    assert.equal(res.status, 200);
    assert.equal(res.json.data.reply, 'Hi!');
  });
});
