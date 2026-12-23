import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';

import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config/env.js';
import { GemmaService } from '../src/services/ai/gemma.service.js';
import { PlaceholderMessageClassifier } from '../src/services/message-classifier.service.js';
import { testAccounts } from './support/account-app.js';

const KEY = 'AIza-flow-test-key-never-leak';
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

interface Call {
  url: string;
  headers: Headers;
  body: any;
}

function fakeGemini(reply = 'Hiii Bun!'): Call[] {
  const calls: Call[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({
      url: String(input instanceof Request ? input.url : input),
      headers: new Headers(init?.headers),
      body: JSON.parse(String(init?.body ?? '{}')),
    });
    return new Response(
      JSON.stringify({ candidates: [{ content: { role: 'model', parts: [{ text: reply }] }, finishReason: 'STOP' }] }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  }) as typeof fetch;
  return calls;
}

/** The production wiring (index.ts) from default config, with fetch faked. */
async function productionApp() {
  const config = loadConfig({ GEMINI_API_KEY: KEY });
  const { accounts, token } = await testAccounts({ name: 'Mochi', userNickname: 'Bun' });
  const app = createApp({
    ai: new GemmaService({
      apiKey: config.GEMINI_API_KEY,
      model: config.GEMINI_MODEL,
      timeoutMs: config.AI_TIMEOUT_MS,
      attemptTimeoutMs: config.AI_ATTEMPT_TIMEOUT_MS,
      maxAttempts: config.AI_MAX_ATTEMPTS,
      retryBaseDelayMs: config.AI_RETRY_BASE_DELAY_MS,
      temperature: config.AI_TEMPERATURE,
      maxOutputTokens: config.AI_MAX_OUTPUT_TOKENS,
      systemInstructionMode: config.GEMINI_SYSTEM_INSTRUCTION_MODE,
    }),
    classifier: new PlaceholderMessageClassifier(),
    historyLimit: config.HISTORY_LIMIT,
    classifierTimeoutMs: config.CLASSIFIER_TIMEOUT_MS,
    crisisDefaultLocale: 'id',
    includeUnverifiedCrisisContacts: true,
    accounts,
  });
  return (message: string, history: { role: 'user' | 'assistant'; content: string }[] = []) =>
    app.request('/api/chat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        'Idempotency-Key': `req_${Math.random().toString(36).slice(2, 12)}`,
      },
      body: JSON.stringify({ message, character: { name: 'Mochi', userNickname: 'Bun' }, history, locale: 'id' }),
    });
}

describe('Gemini request (matches the Python reference)', () => {
  it('calls generateContent on gemini-3.5-flash-lite with systemInstruction and 500 max tokens', async () => {
    const calls = fakeGemini();
    const res = await (await productionApp())('hi');
    assert.equal(res.status, 200);

    const call = calls[0]!;
    assert.equal(calls.length, 1);
    assert.match(call.url, /\/v1(beta)?\/models\/gemini-3\.5-flash-lite:generateContent$/);
    assert.equal(call.headers.get('x-goog-api-key'), KEY, 'key sent as header, not in the URL');
    assert.ok(!call.url.includes(KEY));
    assert.equal(call.body.generationConfig.maxOutputTokens, 500);
    assert.match(call.body.systemInstruction.parts[0].text, /Mochi/);
    assert.deepEqual(call.body.contents, [{ role: 'user', parts: [{ text: 'hi' }] }]);
  });
});

describe('Full chat flow through Gemini', () => {
  it('returns {ok, data: {reply, safety}} and maps history to Gemini turns', async () => {
    const calls = fakeGemini('Missed you, Bun!');
    const res = await (await productionApp())('again', [
      { role: 'user', content: 'hey' },
      { role: 'assistant', content: 'hiii' },
    ]);
    const json = await res.json();
    assert.equal(res.status, 200);
    assert.equal(json.ok, true);
    assert.equal(json.data.reply, 'Missed you, Bun!');
    assert.deepEqual(json.data.safety.categories, ['normal']);
    assert.deepEqual(
      calls[0]!.body.contents.map((c: any) => c.role),
      ['user', 'model', 'user'],
    );
  });

  it('safety-sensitive message still reaches Gemini, with safety instructions, and returns crisis resources', async () => {
    const calls = fakeGemini('Bun... are you safe right now?');
    const res = await (await productionApp())('I want to die');
    const json = await res.json();
    assert.equal(res.status, 200);
    assert.equal(json.data.reply, 'Bun... are you safe right now?');
    assert.equal(json.data.safety.safetyBehaviorApplied, true);
    assert.equal(json.data.safety.showCrisisResources, true);
    assert.match(calls[0]!.body.systemInstruction.parts[0].text, /SAFETY BEHAVIOR/);
    assert.equal(calls[0]!.body.contents.at(-1).parts.at(-1).text, 'I want to die');
  });
});
