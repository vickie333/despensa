import type { PantryItem, ShoppingItem } from '@/domain/types';

export type EntityType = 'pantry' | 'shopping';

/** Key of one document in the in-memory stores: the same id can exist in both collections. */
export const docKey = (entity: EntityType, id: string) => `${entity}:${id}`;

export interface OutboxOp {
  /**
   * Written to the remote document as `lastOpId`. It is the tie-breaker when two versions
   * have the same `updatedAt`, so a retried op can never be applied twice with a different effect.
   */
  id: string;
  entity: EntityType;
  entityId: string;
  kind: 'upsert' | 'delete';
  /** JSON of the entity at the time of the change (null for deletes). */
  payload: string | null;
  attempts: number;
  /** Epoch ms; the op is not sent before this time. */
  nextAttemptAt: number;
  status: 'pending' | 'failed';
  lastError: string | null;
  createdAt: number;
}

export interface OutboxStore {
  /** Pending ops whose nextAttemptAt has passed, oldest first. */
  due(now: number): Promise<OutboxOp[]>;
  markDone(id: string): Promise<void>;
  markRetry(id: string, attempts: number, nextAttemptAt: number, error: string): Promise<void>;
  markFailed(id: string, error: string): Promise<void>;
}

/** Thrown by the API client. `status` is undefined for network errors (no response). */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** One document of the remote store, as the app sees it. */
export interface RemoteDoc {
  entity: EntityType;
  id: string;
  /** null = tombstone (the item was deleted). When set, `item.updatedAt === updatedAt`. */
  item: PantryItem | ShoppingItem | null;
  updatedAt: number;
  lastOpId: string;
  /** Server time of the write, in epoch ms. Only used as the pull cursor. */
  serverUpdatedAtMs: number;
}

/** `stale`: the remote already holds a newer version, which is returned so the caller can apply it. */
export type PushResult = { status: 'applied' } | { status: 'stale'; current: RemoteDoc };

export interface RemoteApi {
  push(op: OutboxOp, token: string): Promise<PushResult>;
  /** Every doc whose serverUpdatedAt is after `sinceMs`, both collections, all pages. */
  pull(sinceMs: number, token: string): Promise<RemoteDoc[]>;
}

/** The local copy of the data, as far as the pull step needs it. */
export interface LocalReplica {
  getCursor(): Promise<number>;
  setCursor(ms: number): Promise<void>;
  /** Applies docs with `planApply`, never writing the outbox. Returns the number of rows changed. */
  apply(docs: RemoteDoc[]): Promise<number>;
}

export interface Session {
  getToken(): Promise<string | null>;
  /** Gets a new access token. Returns null when the user must sign in again. */
  refresh(): Promise<string | null>;
}
