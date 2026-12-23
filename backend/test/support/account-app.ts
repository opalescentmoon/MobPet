import { createApp } from '../../src/app.js';
import type { AIService } from '../../src/services/ai/ai.service.js';
import { AuthService, hashSessionToken } from '../../src/services/auth/auth.service.js';
import { LoginThrottle } from '../../src/services/auth/login-throttle.js';
import { PlaceholderMessageClassifier } from '../../src/services/message-classifier.service.js';
import { ProfileService } from '../../src/services/profile.service.js';
import type { AIContext } from '../../src/types/chat.types.js';
import { MemoryAccountRepository } from './memory-account.repository.js';

/** Cheap scrypt cost so tests stay fast. Production uses DEFAULT_COST. */
export const TEST_HASH_COST = { N: 1024, r: 8, p: 1 };

export class RecordingAI implements AIService {
  contexts: AIContext[] = [];
  async generateReply(context: AIContext) {
    this.contexts.push(structuredClone(context));
    return 'Hi!';
  }
  get last() {
    return this.contexts.at(-1)!;
  }
}

export interface Json {
  status: number;
  json: any;
  headers: Headers;
}

/** The real app with in-memory accounts, a fake AI and a controllable clock. */
export function accountApp(
  options: {
    now?: Date;
    maxBodyBytes?: number;
    chatRateLimit?: { maxRequests?: number; windowMs?: number };
  } = {},
) {
  const clock = { now: options.now ?? new Date('2026-12-21T10:00:00Z') };
  const now = () => clock.now;
  const repo = new MemoryAccountRepository();
  const ai = new RecordingAI();
  const auth = new AuthService(repo, {
    sessionTtlMs: 30 * 24 * 60 * 60 * 1000,
    hashCost: TEST_HASH_COST,
    now,
    throttle: new LoginThrottle({ now: () => clock.now.getTime() }),
  });
  const profile = new ProfileService(repo, now);
  const app = createApp({
    ai,
    classifier: new PlaceholderMessageClassifier(),
    historyLimit: 20,
    classifierTimeoutMs: 500,
    crisisDefaultLocale: 'id',
    includeUnverifiedCrisisContacts: true,
    accounts: { auth, profile },
    maxBodyBytes: options.maxBodyBytes,
    chatRateLimit: {
      ...options.chatRateLimit,
      now: () => clock.now.getTime(),
    },
  });

  async function call(method: string, path: string, body?: unknown, token?: string, headers: Record<string, string> = {}): Promise<Json> {
    const res = await app.request(path, {
      method,
      headers: {
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await res.text();
    return { status: res.status, json: text ? JSON.parse(text) : null, headers: res.headers };
  }

  let seq = 0;
  /** Registers a fresh user and returns its token. */
  async function signUp(overrides: Partial<{ username: string; email: string; password: string }> = {}) {
    const n = ++seq;
    const body = { username: `user${n}`, email: `user${n}@example.com`, password: 'secret123', ...overrides };
    const res = await call('POST', '/api/auth/register', body);
    if (res.status !== 201) throw new Error(`register failed: ${res.status} ${JSON.stringify(res.json)}`);
    return { token: res.json.data.token as string, userId: res.json.data.user.id as string, ...body };
  }

  return { app, repo, ai, auth, profile, clock, call, signUp };
}

/**
 * Creates an in-memory accounts bundle with one pre-seeded signed-in user and
 * returns `{ accounts, token, userId, repo }`. Fast (no scrypt hashing) for
 * chat/idempotency/contract tests that only need a valid Bearer token.
 */
export async function testAccounts(characterOverrides?: {
  name?: string;
  gender?: string | null;
  bio?: string;
  personality?: string;
  styleRules?: string[];
  userNickname?: string | null;
  additionalInstructions?: string | null;
}) {
  const repo = new MemoryAccountRepository();
  const auth = new AuthService(repo, { sessionTtlMs: 30 * 24 * 60 * 60 * 1000, hashCost: TEST_HASH_COST });
  const profile = new ProfileService(repo);
  const user = await repo.createAccount({
    username: 'testuser',
    email: 'testuser@example.com',
    passwordHash: 'scrypt$1024$8$1$salt$hash',
    character: {
      name: characterOverrides?.name ?? 'Mochi',
      gender: characterOverrides?.gender ?? null,
      bio: characterOverrides?.bio ?? '',
      personality: characterOverrides?.personality ?? '',
      styleRules: characterOverrides?.styleRules ?? [],
    },
  });
  const active = [...repo.characters.values()].find((c) => c.ownerId === user.id)!;
  if (characterOverrides?.userNickname !== undefined) {
    active.userNickname = characterOverrides.userNickname;
  }
  if (characterOverrides?.additionalInstructions !== undefined) {
    active.additionalPrompt = characterOverrides.additionalInstructions;
  }
  const token = 'test_session_token_abcdefghijklmnopqrstuvwxyz';
  await repo.createSession({
    userId: user.id,
    tokenHash: hashSessionToken(token),
    expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
  });
  return { accounts: { auth, profile }, token, userId: user.id, repo };
}
