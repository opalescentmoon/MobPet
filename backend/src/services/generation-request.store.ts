// Persistent idempotency and lifecycle for one chat generation, on top of the
// GenerationRequest table. It is NOT wired into /api/chat yet (that route is
// anonymous and still uses the in-memory IdempotencyStore); see
// docs/database.md section 12 for the integration path.
//
// The rules live here, the guarantees live in the database:
//  - UNIQUE(userId, idempotencyKey)       one request per submission
//  - UNIQUE(userMessageId / assistantMessageId)   one request per message, one claim per reply
//  - composite FKs                        messages and conversation agree on user and conversation
//  - CHECK COMPLETED <=> assistantMessageId set   (immediate, never deferred)
//
// Fencing: every claim or takeover mints a new leaseToken, and every
// worker-side change (complete, fail, heartbeat, settle) is conditional on the
// token it was given. A worker whose lease was taken over holds a stale token
// and its changes match zero rows, so it can neither complete nor fail the
// request, and a reply it produced is rolled back.
//
// Every multi-row step is ONE transaction that either commits everything or
// throws, so a lost race leaves no orphan message behind.
import { createHash, randomUUID } from 'node:crypto';

import type { Db } from '../prisma/db.js';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

export type GenerationStatus =
  | 'PENDING'
  | 'PROCESSING'
  | 'COMPLETED'
  | 'FAILED'
  | 'CANCEL_REQUESTED'
  | 'CANCELLED';

export interface GenerationRequestRow {
  id: string;
  userId: string;
  conversationId: string;
  userMessageId: string;
  assistantMessageId: string | null;
  idempotencyKey: string;
  requestFingerprint: string;
  status: GenerationStatus;
  attemptCount: number;
  lastError: string | null;
  leaseExpiresAt: Date | null;
  /**
   * Fencing token of the worker that currently holds the request. Only the
   * worker that claimed or recovered it ever receives it (see ClaimResult);
   * never send it to a client.
   */
  leaseToken: string | null;
}

/** What a worker must present to change a request it holds. */
export type LeaseHolder = Pick<GenerationRequestRow, 'id' | 'leaseToken'>;

/** The same Idempotency-Key was sent again with different content. Maps to HTTP 409. */
export class IdempotencyKeyReusedError extends Error {
  readonly code = 'IDEMPOTENCY_KEY_REUSED';
  constructor() {
    super('This Idempotency-Key was already used with a different request.');
  }
}

/** Thrown inside a transaction to roll it back when the request is no longer completable. */
class NotCompletable extends Error {}

export interface ClaimInput {
  userId: string;
  conversationId: string;
  idempotencyKey: string;
  /** The user's message text, stored as the USER message. */
  content: string;
  /**
   * Everything that defines "the same request" (message, character profile,
   * history, locale ...). Hashed into requestFingerprint.
   */
  fingerprintSource: unknown;
}

export type ClaimResult =
  | { outcome: 'started'; request: GenerationRequestRow }
  /**
   * A request with this key already exists (a retry): do not generate again.
   * The token is withheld (null): a retry never becomes the lease holder.
   */
  | { outcome: 'existing'; request: GenerationRequestRow };

export interface StoreOptions {
  /** How long a worker may hold a request before others may take it over. */
  leaseMs: number;
  /** A request abandoned this many times is marked FAILED instead of retried. */
  maxAttempts: number;
  now?: () => Date;
}

/** Stable SHA-256 over canonical JSON (object keys sorted), so key order never matters. */
export function fingerprintOf(source: unknown): string {
  return createHash('sha256').update(canonicalJson(source)).digest('hex');
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

function isIdempotencyConflict(error: unknown): boolean {
  const e = error as { sqlState?: string; constraint?: string; message?: string } | undefined;
  return e?.sqlState === '23505' && /idempotencyKey/.test(`${e.constraint ?? ''} ${e.message ?? ''}`);
}

export class GenerationRequestStore {
  private readonly now: () => Date;

  constructor(
    private readonly db: Db,
    private readonly options: StoreOptions,
  ) {
    this.now = options.now ?? (() => new Date());
  }

  private leaseEnd(): Date {
    return new Date(this.now().getTime() + this.options.leaseMs);
  }

  /** The request for (userId, key), if any. */
  async findByKey(userId: string, idempotencyKey: string): Promise<GenerationRequestRow | null> {
    return (await this.db.orm.public.GenerationRequest.where({ userId, idempotencyKey }).first()) as GenerationRequestRow | null;
  }

  async get(id: string): Promise<GenerationRequestRow | null> {
    return (await this.db.orm.public.GenerationRequest.where({ id }).first()) as GenerationRequestRow | null;
  }

  /**
   * Starts a generation, or recognises a retry.
   *
   * One transaction inserts the USER message and the request (already
   * PROCESSING, with a lease: the caller is the worker). When the key already
   * exists the unique constraint aborts the transaction, so the retry stores
   * no second user message. The caller must belong to the conversation: the
   * (conversationId, userId) foreign key rejects anyone else.
   */
  async claim(input: ClaimInput): Promise<ClaimResult> {
    const fingerprint = fingerprintOf(input.fingerprintSource);

    const existing = await this.findByKey(input.userId, input.idempotencyKey);
    if (existing) return this.asRetry(existing, fingerprint);

    try {
      const request = await this.db.transaction(async (tx) => {
        const message = await tx.orm.public.Message.create({
          conversationId: input.conversationId,
          role: 'USER',
          content: input.content,
        });
        const startedAt = this.now();
        return (await tx.orm.public.GenerationRequest.create({
          userId: input.userId,
          conversationId: input.conversationId,
          userMessageId: message.id,
          idempotencyKey: input.idempotencyKey,
          requestFingerprint: fingerprint,
          status: 'PROCESSING',
          attemptCount: 1,
          startedAt,
          leaseExpiresAt: this.leaseEnd(),
          leaseToken: randomUUID(),
        })) as GenerationRequestRow;
      });
      return { outcome: 'started', request };
    } catch (error) {
      if (!isIdempotencyConflict(error)) throw error;
      // A concurrent retry won; its transaction committed before ours failed.
      const winner = await this.findByKey(input.userId, input.idempotencyKey);
      if (!winner) throw error;
      return this.asRetry(winner, fingerprint);
    }
  }

  private asRetry(request: GenerationRequestRow, fingerprint: string): ClaimResult {
    if (request.requestFingerprint !== fingerprint) throw new IdempotencyKeyReusedError();
    return { outcome: 'existing', request: { ...request, leaseToken: null } };
  }

  /**
   * Stores the assistant reply and completes the request, or does neither.
   *
   * The CHECK "COMPLETED <=> assistantMessageId IS NOT NULL" is immediate, so
   * the status can only change in the same statement that links the reply.
   * Hence: (1) insert the assistant message, (2) one conditional UPDATE sets
   * status, assistantMessageId and completedAt, (3) commit only if exactly one
   * row changed. If cancellation (or another terminal state) won the race the
   * UPDATE matches nothing, the transaction is rolled back, and the reply is
   * never persisted.
   */
  async complete(
    request: Pick<GenerationRequestRow, 'id' | 'conversationId' | 'userMessageId' | 'leaseToken'>,
    reply: { content: string; safetyCategories?: string[] },
  ): Promise<
    | { completed: true; assistantMessageId: string }
    /** `leaseLost`: the request is still open but another worker holds it now. */
    | { completed: false; status: GenerationStatus; leaseLost: boolean }
  > {
    if (!request.leaseToken) return { completed: false, status: (await this.get(request.id))?.status ?? 'CANCELLED', leaseLost: true };
    try {
      const assistantMessageId = await this.db.transaction(async (tx) => {
        const message = await tx.orm.public.Message.create({
          conversationId: request.conversationId,
          role: 'ASSISTANT',
          content: reply.content,
          replyToMessageId: request.userMessageId,
          safetyCategories: reply.safetyCategories ?? [],
        });
        const changed = await tx.orm.public.GenerationRequest
          .where((r) => r.id.eq(request.id))
          .where((r) => r.status.in(['PENDING', 'PROCESSING']))
          .where((r) => r.leaseToken.eq(request.leaseToken!))
          .updateAndCount({ status: 'COMPLETED', assistantMessageId: message.id, completedAt: this.now() });
        if (changed !== 1) throw new NotCompletable();
        await tx.orm.public.Conversation.where({ id: request.conversationId }).update({ lastMessageAt: this.now() });
        return message.id as string;
      });
      return { completed: true, assistantMessageId };
    } catch (error) {
      if (!(error instanceof NotCompletable)) throw error;
      const current = await this.get(request.id);
      const open = current?.status === 'PROCESSING' || current?.status === 'PENDING';
      return {
        completed: false,
        status: current?.status ?? 'CANCELLED',
        leaseLost: open && current?.leaseToken !== request.leaseToken,
      };
    }
  }

  /**
   * The user cancelled. PENDING has no worker, so it is cancelled at once; a
   * PROCESSING request becomes CANCEL_REQUESTED, which blocks complete()
   * while the worker winds down. Returns false when it was already terminal.
   */
  async requestCancel(id: string): Promise<boolean> {
    const at = this.now();
    const pending = await this.db.orm.public.GenerationRequest
      .where((r) => r.id.eq(id))
      .where((r) => r.status.eq('PENDING'))
      .updateAndCount({ status: 'CANCELLED', cancelledAt: at });
    if (pending === 1) return true;
    const processing = await this.db.orm.public.GenerationRequest
      .where((r) => r.id.eq(id))
      .where((r) => r.status.eq('PROCESSING'))
      .updateAndCount({ status: 'CANCEL_REQUESTED' });
    return processing === 1;
  }

  /** The worker saw CANCEL_REQUESTED and stopped. */
  async settleCancelled(holder: LeaseHolder): Promise<boolean> {
    if (!holder.leaseToken) return false;
    const changed = await this.db.orm.public.GenerationRequest
      .where((r) => r.id.eq(holder.id))
      .where((r) => r.status.eq('CANCEL_REQUESTED'))
      .where((r) => r.leaseToken.eq(holder.leaseToken!))
      .updateAndCount({ status: 'CANCELLED', cancelledAt: this.now() });
    return changed === 1;
  }

  /** Attempts are exhausted. Only a request still being processed can fail. */
  async fail(holder: LeaseHolder, lastError: string): Promise<boolean> {
    if (!holder.leaseToken) return false;
    const changed = await this.db.orm.public.GenerationRequest
      .where((r) => r.id.eq(holder.id))
      .where((r) => r.status.eq('PROCESSING'))
      .where((r) => r.leaseToken.eq(holder.leaseToken!))
      .updateAndCount({ status: 'FAILED', lastError: lastError.slice(0, 500), completedAt: this.now() });
    return changed === 1;
  }

  /** Extends the lease of a request this worker still holds. */
  async heartbeat(holder: LeaseHolder): Promise<boolean> {
    if (!holder.leaseToken) return false;
    const changed = await this.db.orm.public.GenerationRequest
      .where((r) => r.id.eq(holder.id))
      .where((r) => r.status.eq('PROCESSING'))
      .where((r) => r.leaseToken.eq(holder.leaseToken!))
      .updateAndCount({ leaseExpiresAt: this.leaseEnd() });
    return changed === 1;
  }

  /**
   * Recovers requests abandoned by a crashed worker. For each row whose lease
   * has expired it makes ONE compare-and-set update (matching the lease value
   * it read), so two sweepers can never both take the same row:
   *  - PROCESSING, attempts left  -> stays PROCESSING with a fresh lease, a NEW
   *    leaseToken (fencing the previous worker out) and attemptCount + 1;
   *    returned in `taken` for the caller to re-run
   *  - PROCESSING, out of attempts -> FAILED
   *  - CANCEL_REQUESTED            -> CANCELLED (the worker will never settle it)
   */
  async recoverExpired(): Promise<{ taken: GenerationRequestRow[]; failed: string[]; cancelled: string[] }> {
    const now = this.now();
    const expired = (await this.db.orm.public.GenerationRequest
      .where((r) => r.status.in(['PROCESSING', 'CANCEL_REQUESTED']))
      .where((r) => r.leaseExpiresAt.lt(now))
      .all()) as GenerationRequestRow[];

    const taken: GenerationRequestRow[] = [];
    const failed: string[] = [];
    const cancelled: string[] = [];
    for (const row of expired) {
      if (row.status === 'CANCEL_REQUESTED') {
        const n = await this.db.orm.public.GenerationRequest
          .where((r) => r.id.eq(row.id))
          .where((r) => r.status.eq(row.status))
          .where((r) => r.leaseExpiresAt.eq(row.leaseExpiresAt!))
          .updateAndCount({ status: 'CANCELLED', cancelledAt: now });
        if (n === 1) cancelled.push(row.id);
      } else if (row.attemptCount >= this.options.maxAttempts) {
        const n = await this.db.orm.public.GenerationRequest
          .where((r) => r.id.eq(row.id))
          .where((r) => r.status.eq(row.status))
          .where((r) => r.leaseExpiresAt.eq(row.leaseExpiresAt!))
          .updateAndCount({ status: 'FAILED', lastError: 'abandoned: attempts exhausted', completedAt: now });
        if (n === 1) failed.push(row.id);
      } else {
        const lease = this.leaseEnd();
        const token = randomUUID();
        const n = await this.db.orm.public.GenerationRequest
          .where((r) => r.id.eq(row.id))
          .where((r) => r.status.eq(row.status))
          .where((r) => r.leaseExpiresAt.eq(row.leaseExpiresAt!))
          .updateAndCount({ attemptCount: row.attemptCount + 1, leaseExpiresAt: lease, leaseToken: token });
        if (n === 1) taken.push({ ...row, attemptCount: row.attemptCount + 1, leaseExpiresAt: lease, leaseToken: token });
      }
    }
    return { taken, failed, cancelled };
  }
}

export type { Tx as GenerationTx };
