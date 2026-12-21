// The 3-day inactivity notification ("Hey, I miss you!").
//
// A recurring in-process job, started with the server. Each run:
//   1. finds users with notifications on whose latest chat message (server
//      time, UserSettings.lastChatActivityAt) is older than 72 hours and who
//      were not notified for this quiet period yet;
//   2. skips users without a push token (they stay eligible for later);
//   3. claims the user with a compare-and-set update that re-checks, at that
//      moment, that they are still quiet since the same message, still have
//      notifications on and were not notified. Two servers, or two runs, can
//      never both claim one quiet period;
//   4. sends ONE notification: the active character's name as the title and a
//      body picked at random from config/inactivity-messages.ts. No AI model is
//      called, so no tokens are spent;
//   5. keeps the claim if any device received it. If every device failed
//      temporarily, the claim is released so a later run tries again. Dead
//      tokens are removed.
//
// A new chat message sets lastChatActivityAt and clears the claim, which
// starts a new quiet period. Turning notifications off makes step 3 fail, so
// nothing queued is sent afterwards.
import { pickInactivityMessage } from '../../config/inactivity-messages.js';
import type { AccountRepository } from '../../repositories/account.repository.js';
import type { PushSender } from './push-sender.js';

/** Structured log sink (same shape as ChatLogger; ids and counts only, never message text). */
export interface NotifierLogger {
  info(event: string, data: Record<string, unknown>): void;
}

export const INACTIVITY_PERIOD_MS = 72 * 60 * 60 * 1000;

export interface InactivityNotifierOptions {
  periodMs?: number;
  /** Users handled per run, oldest quiet period first. */
  batchSize?: number;
  now?: () => Date;
  random?: () => number;
  logger?: NotifierLogger;
}

export interface InactivityRunResult {
  /** Users who received a notification on at least one device. */
  notified: number;
  /** Eligible but no device token yet. */
  skippedNoDevice: number;
  /** Claimed by someone else, or became active / turned notifications off. */
  skippedClaim: number;
  /** Every device failed temporarily; the claim was released. */
  failed: number;
  removedTokens: number;
}

export class InactivityNotifier {
  private readonly periodMs: number;
  private readonly batchSize: number;
  private readonly now: () => Date;
  private readonly random: () => number;
  private readonly logger: NotifierLogger;
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<InactivityRunResult> | undefined;

  constructor(
    private readonly repo: AccountRepository,
    private readonly push: PushSender,
    options: InactivityNotifierOptions = {},
  ) {
    this.periodMs = options.periodMs ?? INACTIVITY_PERIOD_MS;
    this.batchSize = options.batchSize ?? 100;
    this.now = options.now ?? (() => new Date());
    this.random = options.random ?? Math.random;
    this.logger = options.logger ?? { info: () => {} };
  }

  /** One sweep. Concurrent calls share the run in progress. */
  runOnce(): Promise<InactivityRunResult> {
    this.running ??= this.sweep().finally(() => {
      this.running = undefined;
    });
    return this.running;
  }

  /** Runs every `intervalMs` (and once shortly after start). Never keeps the process alive. */
  start(intervalMs: number, firstRunDelayMs = 30_000): void {
    if (this.timer) return;
    const tick = () =>
      this.runOnce().catch((error) =>
        console.warn('Inactivity notifier run failed:', error instanceof Error ? error.message : error),
      );
    setTimeout(tick, firstRunDelayMs).unref();
    this.timer = setInterval(tick, intervalMs);
    this.timer.unref();
  }

  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  private async sweep(): Promise<InactivityRunResult> {
    const result: InactivityRunResult = { notified: 0, skippedNoDevice: 0, skippedClaim: 0, failed: 0, removedTokens: 0 };
    if (!this.push.enabled) return result;

    const cutoff = new Date(this.now().getTime() - this.periodMs);
    const candidates = await this.repo.findInactiveCandidates(cutoff, this.batchSize);

    for (const candidate of candidates) {
      const tokens = await this.repo.listPushTokens(candidate.userId);
      if (tokens.length === 0) {
        result.skippedNoDevice += 1;
        continue;
      }

      const claimedAt = this.now();
      if (!(await this.repo.claimInactivityNotification(candidate.userId, candidate.lastChatActivityAt, claimedAt))) {
        result.skippedClaim += 1;
        continue;
      }

      const character = await this.repo.getActiveCharacter(candidate.userId);
      const title = character?.name.trim() || 'MobPet';
      const body = pickInactivityMessage(this.random);

      let delivered = 0;
      for (const token of tokens) {
        const outcome = await this.push.send({ token, title, body, data: { type: 'inactivity', route: 'chat' } });
        if (outcome.status === 'sent') delivered += 1;
        else if (outcome.status === 'invalid_token') {
          await this.repo.deletePushToken(token);
          result.removedTokens += 1;
        } else {
          this.logger.info('inactivity.push_failed', { userId: candidate.userId, reason: outcome.reason });
        }
      }

      if (delivered > 0) {
        result.notified += 1;
        this.logger.info('inactivity.notified', { userId: candidate.userId, devices: delivered });
      } else {
        await this.repo.releaseInactivityClaim(candidate.userId, claimedAt);
        result.failed += 1;
      }
    }
    return result;
  }
}
