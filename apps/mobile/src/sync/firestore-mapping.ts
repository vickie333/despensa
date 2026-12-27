import { pantryFieldsSchema, shoppingFieldsSchema, syncFieldsSchema } from '@despensa/shared';

import type { PantryItem, ShoppingItem } from '@/domain/types';

import { ApiError, type EntityType, type OutboxOp, type RemoteDoc } from './types';

/**
 * Pure translation between outbox ops, Firestore documents and `RemoteDoc`.
 * It never imports React Native Firebase, so Jest can test it (guardrail G1).
 */

/** The data of a Firestore document, without `serverUpdatedAt` (set by the server). */
export type RemoteFields = Record<string, unknown> & {
  updatedAt: number;
  lastOpId: string;
  deleted: boolean;
};

const ENTITY_SCHEMAS = {
  pantry: pantryFieldsSchema,
  shopping: shoppingFieldsSchema,
};

function parsePayload(payload: string | null): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(payload ?? '');
    if (typeof parsed === 'object' && parsed !== null) return parsed as Record<string, unknown>;
  } catch {
    // Falls through to the error below.
  }
  throw new ApiError('Invalid item', 400);
}

/** Builds the Firestore data for an op. Throws a 400 (never retried) when the item is invalid. */
export function toRemoteFields(op: OutboxOp): RemoteFields {
  if (op.kind === 'delete') {
    return { deleted: true, updatedAt: op.createdAt, lastOpId: op.id };
  }

  const payload = parsePayload(op.payload);
  const itemFields = ENTITY_SCHEMAS[op.entity].safeParse(payload);
  const updatedAt = payload.updatedAt;
  if (!itemFields.success || typeof updatedAt !== 'number' || !Number.isInteger(updatedAt)) {
    throw new ApiError('Invalid item', 400);
  }
  return { ...itemFields.data, updatedAt, lastOpId: op.id, deleted: false };
}

function buildItem(entity: EntityType, id: string, fields: Record<string, unknown>, updatedAt: number) {
  const parsed = ENTITY_SCHEMAS[entity].safeParse(fields);
  if (!parsed.success) return null;
  return { id, ...parsed.data, updatedAt } as PantryItem | ShoppingItem;
}

/** The `RemoteDoc` that pushing `op` would store. Used by FakeRemote. Throws a 400 for an invalid op. */
export function toRemoteDoc(op: OutboxOp, serverUpdatedAtMs: number): RemoteDoc {
  const fields = toRemoteFields(op);
  const item = fields.deleted ? null : buildItem(op.entity, op.entityId, fields, fields.updatedAt);
  return {
    entity: op.entity,
    id: op.entityId,
    item,
    updatedAt: fields.updatedAt,
    lastOpId: fields.lastOpId,
    serverUpdatedAtMs,
  };
}

function readServerTimeMs(value: unknown): number | null {
  if (typeof value !== 'object' || value === null) return null;
  const { toMillis } = value as { toMillis?: unknown };
  if (typeof toMillis !== 'function') return null;
  const millis: unknown = toMillis.call(value);
  return typeof millis === 'number' ? millis : null;
}

/** Reads a Firestore document. Returns null for an invalid one, which the pull skips. */
export function fromRemoteData(entity: EntityType, id: string, data: Record<string, unknown>): RemoteDoc | null {
  const syncFields = syncFieldsSchema.safeParse(data);
  const serverUpdatedAtMs = readServerTimeMs(data.serverUpdatedAt);
  if (!syncFields.success || serverUpdatedAtMs === null) return null;

  const { updatedAt, lastOpId, deleted } = syncFields.data;
  const item = deleted ? null : buildItem(entity, id, data, updatedAt);
  if (!deleted && item === null) return null;
  return { entity, id, item, updatedAt, lastOpId, serverUpdatedAtMs };
}

/** Status to give each Firestore error code. `undefined` means "no response", like a dropped connection. */
const STATUS_BY_CODE: Record<string, number | undefined> = {
  unavailable: undefined,
  'deadline-exceeded': undefined,
  aborted: 503,
  'resource-exhausted': 429,
  internal: 500,
  unknown: 500,
  unauthenticated: 401,
  'permission-denied': 403,
  'invalid-argument': 400,
  'failed-precondition': 400,
};

/**
 * Turns a Firestore error into an `ApiError`, so `isTransient` decides retries.
 * Errors without a known code are returned as they are: the engine retries them.
 */
export function mapFirestoreError(error: unknown): unknown {
  if (error instanceof ApiError) return error;
  if (typeof error !== 'object' || error === null) return error;
  const { code, message } = error as { code?: unknown; message?: unknown };
  if (typeof code !== 'string') return error;

  const shortCode = code.replace(/^firestore\//, '');
  if (!(shortCode in STATUS_BY_CODE)) return error;
  return new ApiError(typeof message === 'string' ? message : shortCode, STATUS_BY_CODE[shortCode]);
}
