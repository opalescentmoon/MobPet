/**
 * Slows down password guessing per account identifier (sign-in) or per user
 * (password re-entry for sensitive changes). The first `freeAttempts` wrong
 * passwords cost nothing; each further one locks the key for longer
 * (30 s, 1 min, 2 min ... up to `maxLockMs`). A correct password clears it.
 *
 * In memory, per process: it resets on restart and is not shared between
 * instances. Enough for this small single-server project; a shared store
 * (the database or Redis) is needed before running several instances.
 */
export class LoginThrottle {
  private readonly entries = new Map<string, { failures: number; lockedUntil: number }>();
  private readonly now: () => number;
  private readonly freeAttempts: number;
  private readonly baseLockMs: number;
  private readonly maxLockMs: number;

  constructor(options: { now?: () => number; freeAttempts?: number; baseLockMs?: number; maxLockMs?: number } = {}) {
    this.now = options.now ?? Date.now;
    this.freeAttempts = options.freeAttempts ?? 5;
    this.baseLockMs = options.baseLockMs ?? 30_000;
    this.maxLockMs = options.maxLockMs ?? 15 * 60_000;
  }

  /** Seconds until the key may try again; 0 when it may try now. */
  retryAfterS(key: string): number {
    const entry = this.entries.get(key);
    if (!entry) return 0;
    const left = entry.lockedUntil - this.now();
    return left > 0 ? Math.ceil(left / 1000) : 0;
  }

  recordFailure(key: string): void {
    const entry = this.entries.get(key) ?? { failures: 0, lockedUntil: 0 };
    entry.failures += 1;
    const over = entry.failures - this.freeAttempts;
    if (over > 0) {
      entry.lockedUntil = this.now() + Math.min(this.baseLockMs * 2 ** (over - 1), this.maxLockMs);
    }
    this.entries.set(key, entry);
    if (this.entries.size > 10_000) this.prune();
  }

  reset(key: string): void {
    this.entries.delete(key);
  }

  private prune(): void {
    const now = this.now();
    for (const [key, entry] of this.entries) {
      if (entry.lockedUntil < now - this.maxLockMs) this.entries.delete(key);
    }
  }
}
