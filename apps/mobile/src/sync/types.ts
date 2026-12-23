export type EntityType = 'pantry' | 'shopping';

export interface OutboxOp {
  /** Also sent as the Idempotency-Key header: a retried op is never applied twice. */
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

export interface RemoteApi {
  push(op: OutboxOp, token: string): Promise<void>;
}

export interface Session {
  getToken(): Promise<string | null>;
  /** Gets a new access token. Returns null when the user must sign in again. */
  refresh(): Promise<string | null>;
}
