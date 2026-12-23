import { ApiError, type OutboxOp, type RemoteApi } from './types';

export interface FakeRemoteOptions {
  /** Chance (0–1) that a request fails as if the connection dropped. */
  failureRate?: number;
  latencyMs?: number;
  validToken?: (token: string) => boolean;
  random?: () => number;
}

interface StoredEntity {
  payload: string | null;
  deleted: boolean;
  updatedAt: number;
}

/**
 * In-memory stand-in for the backend, so the app runs without a server.
 * It behaves like the real contract would:
 * - Idempotency-Key: an op id seen before is acknowledged and not applied again.
 * - Last write wins by `updatedAt`, so an old retry can't overwrite newer data.
 */
export class FakeRemote implements RemoteApi {
  readonly entities = new Map<string, StoredEntity>();
  readonly appliedOps = new Set<string>();
  requests = 0;

  constructor(private readonly options: FakeRemoteOptions = {}) {}

  async push(op: OutboxOp, token: string): Promise<void> {
    const { failureRate = 0, latencyMs = 0, validToken = () => true, random = Math.random } =
      this.options;
    this.requests++;
    if (latencyMs > 0) await new Promise((resolve) => setTimeout(resolve, latencyMs));
    if (random() < failureRate) throw new ApiError('Network request failed');
    if (!validToken(token)) throw new ApiError('Unauthorized', 401);

    if (this.appliedOps.has(op.id)) return;

    const key = `${op.entity}:${op.entityId}`;
    const updatedAt = op.payload ? (JSON.parse(op.payload).updatedAt as number) : op.createdAt;
    const current = this.entities.get(key);
    if (!current || updatedAt >= current.updatedAt) {
      this.entities.set(key, { payload: op.payload, deleted: op.kind === 'delete', updatedAt });
    }
    this.appliedOps.add(op.id);
  }
}
