import { backoffDelay, type BackoffOptions, DEFAULT_BACKOFF } from './backoff';
import { ApiError, type OutboxStore, type RemoteApi, type Session } from './types';

export const MAX_ATTEMPTS = 8;

export type SkipReason = 'offline' | 'low-power' | 'signed-out';

export interface FlushResult {
  pushed: number;
  retrying: number;
  failed: number;
  skipped?: SkipReason;
}

export interface SyncEngineDeps {
  outbox: OutboxStore;
  api: RemoteApi;
  session: Session;
  isOnline: () => Promise<boolean>;
  isLowPowerMode: () => boolean;
  now?: () => number;
  random?: () => number;
  backoff?: BackoffOptions;
}

/**
 * Transient: no response, timeout, rate limit or server error. Worth retrying.
 * Anything else (400, 403, 404, 409, 422) will fail the same way again.
 */
export function isTransient(error: unknown): boolean {
  if (!(error instanceof ApiError)) return true;
  const { status } = error;
  return status === undefined || status === 408 || status === 429 || status >= 500;
}

/**
 * Sends queued local changes to the server, oldest first.
 *
 * - Stops at the first transient error so changes to the same item keep their order.
 * - Retries with exponential backoff and jitter, up to MAX_ATTEMPTS.
 * - On 401 it refreshes the token once and retries the same op.
 * - Doesn't run offline or in low power mode: the queue waits, nothing is lost.
 */
export class SyncEngine {
  private running: Promise<FlushResult> | null = null;

  constructor(private readonly deps: SyncEngineDeps) {}

  /** Concurrent calls share the same run instead of sending ops twice. */
  flush(): Promise<FlushResult> {
    this.running ??= this.run().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async run(): Promise<FlushResult> {
    const { outbox, api, session, isOnline, isLowPowerMode } = this.deps;
    const now = this.deps.now ?? Date.now;
    const result: FlushResult = { pushed: 0, retrying: 0, failed: 0 };

    if (!(await isOnline())) return { ...result, skipped: 'offline' };
    if (isLowPowerMode()) return { ...result, skipped: 'low-power' };

    let token = await session.getToken();
    if (!token) return { ...result, skipped: 'signed-out' };

    let refreshed = false;
    for (const op of await outbox.due(now())) {
      try {
        try {
          await api.push(op, token);
        } catch (error) {
          if (!(error instanceof ApiError) || error.status !== 401 || refreshed) throw error;
          refreshed = true;
          const newToken = await session.refresh();
          if (!newToken) return { ...result, skipped: 'signed-out' };
          token = newToken;
          await api.push(op, token);
        }
        await outbox.markDone(op.id);
        result.pushed++;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const attempts = op.attempts + 1;
        if (!isTransient(error) || attempts >= MAX_ATTEMPTS) {
          await outbox.markFailed(op.id, message);
          result.failed++;
          continue;
        }
        const delay = backoffDelay(attempts, this.deps.random, this.deps.backoff ?? DEFAULT_BACKOFF);
        await outbox.markRetry(op.id, attempts, now() + delay, message);
        result.retrying++;
        break;
      }
    }
    return result;
  }
}
