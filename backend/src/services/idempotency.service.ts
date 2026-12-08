/** The same Idempotency-Key was reused for a different request body. */
export class IdempotencyConflictError extends Error {
  constructor() {
    super('Idempotency key was already used with a different request.');
    this.name = 'IdempotencyConflictError';
  }
}

interface Entry<T> {
  fingerprint: string;
  promise: Promise<T>;
  /** Set once the work has finished successfully. Pending entries don't expire. */
  expiresAt: number | null;
}

/**
 * In-memory deduplication of retried requests, keyed by the client's
 * `Idempotency-Key`.
 *
 * - First call for a key runs the work (one Gemma generation).
 * - A call that arrives while it is still running awaits the same promise
 *   instead of starting another generation.
 * - A call after it finished gets the stored result.
 * - Failures are not stored, so a retry after an error generates again.
 *
 * Single-process only; use a shared store (e.g. Redis) if the backend is
 * ever scaled out.
 */
export class IdempotencyStore<T> {
  private readonly entries = new Map<string, Entry<T>>();

  constructor(
    private readonly ttlMs = 10 * 60_000,
    private readonly maxEntries = 1000,
    private readonly now: () => number = Date.now,
  ) {}

  async run(key: string, fingerprint: string, work: () => Promise<T>): Promise<{ value: T; replayed: boolean }> {
    this.prune();

    const existing = this.entries.get(key);
    if (existing) {
      if (existing.fingerprint !== fingerprint) throw new IdempotencyConflictError();
      return { value: await existing.promise, replayed: true };
    }

    const entry: Entry<T> = { fingerprint, promise: undefined as unknown as Promise<T>, expiresAt: null };
    entry.promise = work();
    this.entries.set(key, entry);
    entry.promise.then(
      () => {
        entry.expiresAt = this.now() + this.ttlMs;
      },
      () => {
        if (this.entries.get(key) === entry) this.entries.delete(key);
      },
    );
    return { value: await entry.promise, replayed: false };
  }

  get size(): number {
    return this.entries.size;
  }

  private prune(): void {
    const now = this.now();
    for (const [key, entry] of this.entries) {
      if (entry.expiresAt !== null && entry.expiresAt <= now) this.entries.delete(key);
    }
    // Over capacity: drop the oldest finished entries (Map keeps insertion order).
    for (const [key, entry] of this.entries) {
      if (this.entries.size < this.maxEntries) break;
      if (entry.expiresAt !== null) this.entries.delete(key);
    }
  }
}
