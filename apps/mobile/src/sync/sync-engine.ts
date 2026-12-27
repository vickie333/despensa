import { backoffDelay, type BackoffOptions, DEFAULT_BACKOFF } from './backoff';
import {
  ApiError,
  type LocalReplica,
  type OutboxStore,
  type RemoteApi,
  type RemoteDoc,
  type Session,
} from './types';

export const MAX_ATTEMPTS = 8;

/**
 * A pull asks for docs from this long before the cursor. The server does not promise that a
 * write with an earlier timestamp is visible before a later one, so the last minute is read
 * again. Applying a doc twice changes nothing.
 */
export const PULL_OVERLAP_MS = 60_000;

export type SkipReason = 'offline' | 'low-power' | 'signed-out';

export interface FlushResult {
  pushed: number;
  /** Local rows changed by remote docs (pull, plus newer versions found while pushing). */
  pulled: number;
  retrying: number;
  failed: number;
  skipped?: SkipReason;
}

export interface SyncEngineDeps {
  outbox: OutboxStore;
  api: RemoteApi;
  session: Session;
  replica: LocalReplica;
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

type WithTokenRefresh = <T>(call: (token: string) => Promise<T>) => Promise<T>;

/** Thrown inside a run when the token cannot be refreshed: the run stops as signed out. */
class SignedOutError extends Error {}

/**
 * Sends queued local changes to the server, oldest first, then downloads remote changes.
 *
 * - Stops at the first transient error so changes to the same item keep their order.
 * - Retries with exponential backoff and jitter, up to MAX_ATTEMPTS.
 * - On 401 it refreshes the token once (for the whole run) and retries the same call.
 * - When a push finds a newer remote version, the op counts as delivered and that version
 *   is applied locally.
 * - Pulls only when no op is waiting for a retry. A failed pull is not reported: the next
 *   run tries again.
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
    const { session, isOnline, isLowPowerMode } = this.deps;
    const result: FlushResult = { pushed: 0, pulled: 0, retrying: 0, failed: 0 };

    if (!(await isOnline())) return { ...result, skipped: 'offline' };
    if (isLowPowerMode()) return { ...result, skipped: 'low-power' };

    const firstToken = await session.getToken();
    if (!firstToken) return { ...result, skipped: 'signed-out' };

    const withTokenRefresh = this.createTokenRefresher(firstToken);
    try {
      await this.pushDueOps(result, withTokenRefresh);
      if (result.retrying > 0) return result;
      await this.pullRemote(result, withTokenRefresh);
    } catch (error) {
      if (error instanceof SignedOutError) return { ...result, skipped: 'signed-out' };
      throw error;
    }
    return result;
  }

  /**
   * Returns a function that runs `call` with the current token. On a 401 it refreshes the
   * token once per run (shared by push and pull) and runs `call` again.
   */
  private createTokenRefresher(firstToken: string): WithTokenRefresh {
    let token = firstToken;
    let refreshed = false;
    return async <T>(call: (token: string) => Promise<T>): Promise<T> => {
      try {
        return await call(token);
      } catch (error) {
        if (!(error instanceof ApiError) || error.status !== 401 || refreshed) throw error;
        refreshed = true;
        const newToken = await this.deps.session.refresh();
        if (!newToken) throw new SignedOutError();
        token = newToken;
        return await call(newToken);
      }
    };
  }

  /** Sends due ops oldest first. Stops at the first transient error to keep the order. */
  private async pushDueOps(result: FlushResult, withTokenRefresh: WithTokenRefresh): Promise<void> {
    const { outbox, api } = this.deps;
    const now = this.deps.now ?? Date.now;

    for (const op of await outbox.due(now())) {
      try {
        const outcome = await withTokenRefresh((token) => api.push(op, token));
        await outbox.markDone(op.id);
        result.pushed++;
        if (outcome.status === 'stale') {
          // Applied right after its own op, while a later op for the same item is still queued.
          result.pulled += await this.applyStaleDoc(outcome.current);
        }
      } catch (error) {
        if (error instanceof SignedOutError) throw error;
        const message = error instanceof Error ? error.message : String(error);
        const attempts = op.attempts + 1;
        if (!isTransient(error) || attempts >= MAX_ATTEMPTS) {
          console.warn('[sync] op failed permanently', op.entity, op.entityId, error);
          await outbox.markFailed(op.id, message);
          result.failed++;
          continue;
        }
        const delay = backoffDelay(attempts, this.deps.random, this.deps.backoff ?? DEFAULT_BACKOFF);
        await outbox.markRetry(op.id, attempts, now() + delay, message);
        result.retrying++;
        return;
      }
    }
  }

  /** The op is already delivered, so a failure here is not fatal: a later pull heals the row. */
  private async applyStaleDoc(doc: RemoteDoc): Promise<number> {
    try {
      return await this.deps.replica.apply([doc]);
    } catch (error) {
      console.warn('[sync] applying a newer remote version failed', error);
      return 0;
    }
  }

  /** Downloads remote changes. A failed download is only logged: the next run tries again. */
  private async pullRemote(result: FlushResult, withTokenRefresh: WithTokenRefresh): Promise<void> {
    const { api, replica } = this.deps;
    const cursor = await replica.getCursor();

    let docs: RemoteDoc[];
    try {
      docs = await withTokenRefresh((token) => api.pull(Math.max(0, cursor - PULL_OVERLAP_MS), token));
    } catch (error) {
      if (error instanceof SignedOutError) throw error;
      console.warn('[sync] pull failed', error);
      return;
    }

    result.pulled += await replica.apply(docs);
    const newestServerTime = docs.reduce((newest, doc) => Math.max(newest, doc.serverUpdatedAtMs), cursor);
    if (newestServerTime > cursor) await replica.setCursor(newestServerTime);
  }
}
