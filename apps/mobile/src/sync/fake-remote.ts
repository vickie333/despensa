import { isNewerVersion } from './conflict';
import { toRemoteDoc } from './firestore-mapping';
import { ApiError, docKey, type OutboxOp, type PushResult, type RemoteApi, type RemoteDoc } from './types';

export interface FakeRemoteOptions {
  /** Chance (0–1) that a request fails as if the connection dropped. */
  failureRate?: number;
  latencyMs?: number;
  validToken?: (token: string) => boolean;
  random?: () => number;
}

/**
 * In-memory stand-in for Firestore, for tests. It follows the same contract:
 * - Last write wins by `(updatedAt, lastOpId)`, decided by `isNewerVersion`. An op that is
 *   not newer than the stored version (a retry, or an old write arriving late) is `stale`.
 * - Every write gets a server time from an internal counter, so `pull` can return the docs
 *   written after a cursor.
 */
export class FakeRemote implements RemoteApi {
  readonly docs = new Map<string, RemoteDoc>();
  requests = 0;
  private serverClock = 0;

  constructor(private readonly options: FakeRemoteOptions = {}) {}

  async push(op: OutboxOp, token: string): Promise<PushResult> {
    await this.handleRequest(token);

    const key = docKey(op.entity, op.entityId);
    const stored = this.docs.get(key) ?? null;
    const incoming = toRemoteDoc(op, this.serverClock + 1);
    if (stored && !isNewerVersion(incoming, stored)) return { status: 'stale', current: stored };

    this.serverClock++;
    this.docs.set(key, incoming);
    return { status: 'applied' };
  }

  async pull(sinceMs: number, token: string): Promise<RemoteDoc[]> {
    await this.handleRequest(token);
    return [...this.docs.values()].filter((doc) => doc.serverUpdatedAtMs > sinceMs);
  }

  /** Writes a doc as if another device had pushed it. Returns the stored doc. */
  putFromAnotherDevice(doc: Omit<RemoteDoc, 'serverUpdatedAtMs'>): RemoteDoc {
    const stored = { ...doc, serverUpdatedAtMs: ++this.serverClock };
    this.docs.set(docKey(doc.entity, doc.id), stored);
    return stored;
  }

  private async handleRequest(token: string) {
    const { failureRate = 0, latencyMs = 0, validToken = () => true, random = Math.random } = this.options;
    this.requests++;
    if (latencyMs > 0) await new Promise((resolve) => setTimeout(resolve, latencyMs));
    if (random() < failureRate) throw new ApiError('Network request failed');
    if (!validToken(token)) throw new ApiError('Unauthorized', 401);
  }
}
