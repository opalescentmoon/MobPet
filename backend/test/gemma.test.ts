import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';

import { AIServiceError } from '../src/services/ai/ai.service.js';
import { GemmaService, type GemmaServiceOptions } from '../src/services/ai/gemma.service.js';
import type { AIContext } from '../src/types/chat.types.js';

const KEY = 'AIza-test-key-never-leak';
const realFetch = globalThis.fetch;

interface Captured {
  url: string;
  body: any;
}

/** Replaces fetch so we can see exactly what the SDK sends to the API. */
function mockFetch(respond: () => Response | Promise<Response>): Captured[] {
  const calls: Captured[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input instanceof Request ? input.url : input), body: JSON.parse(String(init?.body ?? '{}')) });
    return respond();
  }) as typeof fetch;
  return calls;
}

const okResponse = () =>
  new Response(JSON.stringify({ candidates: [{ content: { role: 'model', parts: [{ text: ' Hi Bun! ' }] } }] }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });

const options = (over: Partial<GemmaServiceOptions> = {}): GemmaServiceOptions => ({
  apiKey: KEY,
  model: 'gemma-4-31b-it',
  timeoutMs: 2000,
  temperature: 0.9,
  maxOutputTokens: 256,
  systemInstructionMode: 'native',
  ...over,
});

const context: AIContext = {
  systemInstruction: 'SYSTEM TEXT',
  history: [
    { role: 'user', content: 'hey' },
    { role: 'assistant', content: 'hiii' },
  ],
  userMessage: '  original *message* {{user}}  ',
};

afterEach(() => {
  globalThis.fetch = realFetch;
});

describe('GemmaService', () => {
  it('native mode: instructions in systemInstruction, message as its own unchanged part', async () => {
    const calls = mockFetch(okResponse);
    const reply = await new GemmaService(options()).generateReply(context);

    assert.equal(reply, 'Hi Bun!');
    const { body, url } = calls[0]!;
    assert.match(url, /gemma-4-31b-it:generateContent/);
    assert.equal(body.systemInstruction.parts[0].text, 'SYSTEM TEXT');
    assert.deepEqual(
      body.contents.map((c: any) => c.role),
      ['user', 'model', 'user'],
    );
    assert.deepEqual(body.contents.at(-1).parts, [{ text: '  original *message* {{user}}  ' }]);
    assert.ok(!url.includes(KEY), 'key not in URL');
    assert.ok(!JSON.stringify(body).includes(KEY), 'key not in body');
  });

  it('inline mode: instructions as a separate part before the unchanged message', async () => {
    const calls = mockFetch(okResponse);
    await new GemmaService(options({ systemInstructionMode: 'inline' })).generateReply(context);

    const { body } = calls[0]!;
    assert.equal(body.systemInstruction, undefined);
    const parts = body.contents.at(-1).parts;
    assert.equal(parts.length, 2);
    assert.ok(parts[0].text.includes('SYSTEM TEXT'));
    assert.equal(parts[1].text, context.userMessage);
  });

  it('provider error: AIServiceError with the key redacted', async () => {
    mockFetch(() => new Response(JSON.stringify({ error: { code: 400, message: `bad key ${KEY}` } }), { status: 400 }));
    await assert.rejects(new GemmaService(options()).generateReply(context), (err: unknown) => {
      assert.ok(err instanceof AIServiceError);
      assert.equal(err.kind, 'provider');
      assert.ok(!String((err.cause as Error).message).includes(KEY));
      return true;
    });
  });

  it('timeout: AIServiceError kind=timeout', async () => {
    globalThis.fetch = ((_: unknown, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      })) as typeof fetch;
    await assert.rejects(new GemmaService(options({ timeoutMs: 50 })).generateReply(context), (err: unknown) => {
      assert.ok(err instanceof AIServiceError);
      assert.equal(err.kind, 'timeout');
      return true;
    });
  });

  it('empty response: AIServiceError kind=empty_response', async () => {
    mockFetch(() => new Response(JSON.stringify({ candidates: [{ finishReason: 'SAFETY' }] }), { status: 200 }));
    await assert.rejects(new GemmaService(options()).generateReply(context), (err: unknown) => {
      assert.ok(err instanceof AIServiceError);
      assert.equal(err.kind, 'empty_response');
      return true;
    });
  });
});

describe('GemmaService transient failures', () => {
  const unavailable = () =>
    new Response(JSON.stringify({ error: { code: 503, message: 'high demand', status: 'UNAVAILABLE' } }), { status: 503 });

  it('retries 503 and returns the later reply', async () => {
    let n = 0;
    const calls = mockFetch(() => (++n < 3 ? unavailable() : okResponse()));
    const svc = new GemmaService(options({ timeoutMs: 20000, maxAttempts: 3, retryBaseDelayMs: 1 }));
    assert.equal(await svc.generateReply(context), 'Hi Bun!');
    assert.equal(calls.length, 3);
  });

  it('gives up after maxAttempts, keeping the provider error', async () => {
    const calls = mockFetch(unavailable);
    const svc = new GemmaService(options({ timeoutMs: 20000, maxAttempts: 2, retryBaseDelayMs: 1 }));
    await assert.rejects(svc.generateReply(context), (err: unknown) => {
      assert.ok(err instanceof AIServiceError);
      assert.equal(err.kind, 'provider');
      assert.equal(err.httpStatus, 503);
      return true;
    });
    assert.equal(calls.length, 2);
  });

  it('does not retry permanent errors (400)', async () => {
    const calls = mockFetch(() => new Response(JSON.stringify({ error: { code: 400, message: 'bad' } }), { status: 400 }));
    const svc = new GemmaService(options({ timeoutMs: 20000, maxAttempts: 3, retryBaseDelayMs: 1 }));
    await assert.rejects(svc.generateReply(context));
    assert.equal(calls.length, 1);
  });

  it('a hung attempt is cut at the attempt timeout and retried', async () => {
    let n = 0;
    globalThis.fetch = ((_: unknown, init?: RequestInit) => {
      if (++n > 1) return Promise.resolve(okResponse());
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      });
    }) as typeof fetch;
    const svc = new GemmaService(
      options({ timeoutMs: 6000, attemptTimeoutMs: 100, maxAttempts: 2, retryBaseDelayMs: 1 }),
    );
    assert.equal(await svc.generateReply(context), 'Hi Bun!');
    assert.equal(n, 2);
  });

  it('never exceeds the overall deadline', async () => {
    globalThis.fetch = ((_: unknown, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      })) as typeof fetch;
    const started = Date.now();
    const svc = new GemmaService(options({ timeoutMs: 400, attemptTimeoutMs: 300, maxAttempts: 5, retryBaseDelayMs: 1 }));
    await assert.rejects(svc.generateReply(context), (err: unknown) => err instanceof AIServiceError && err.kind === 'timeout');
    assert.ok(Date.now() - started < 1000);
  });
});
