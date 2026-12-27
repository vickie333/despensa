import { fromRemoteData, mapFirestoreError, toRemoteDoc, toRemoteFields } from '@/sync/firestore-mapping';
import { isTransient } from '@/sync/sync-engine';
import { ApiError, type OutboxOp } from '@/sync/types';

const OP_ID = 'a0000000-0000-4000-8000-000000000000';

const pantryPayload = {
  id: 'a',
  name: 'Rice',
  category: 'grains',
  quantity: 2,
  minQuantity: 1,
  unit: 'kg',
  expiresOn: null,
  updatedAt: 1_000,
};

function opFor(overrides: Partial<OutboxOp>): OutboxOp {
  return {
    id: OP_ID,
    entity: 'pantry',
    entityId: 'a',
    kind: 'upsert',
    payload: JSON.stringify(pantryPayload),
    attempts: 0,
    nextAttemptAt: 0,
    status: 'pending',
    lastError: null,
    createdAt: 2_000,
    ...overrides,
  };
}

describe('toRemoteFields', () => {
  it('builds the document data of an upsert, without the local id', () => {
    expect(toRemoteFields(opFor({}))).toEqual({
      name: 'Rice',
      category: 'grains',
      quantity: 2,
      minQuantity: 1,
      unit: 'kg',
      expiresOn: null,
      updatedAt: 1_000,
      lastOpId: OP_ID,
      deleted: false,
    });
  });

  it('builds a bare tombstone for deletes', () => {
    expect(toRemoteFields(opFor({ kind: 'delete', payload: null }))).toEqual({
      deleted: true,
      updatedAt: 2_000,
      lastOpId: OP_ID,
    });
  });

  it('rejects an invalid payload with a 400', () => {
    const tooLong = JSON.stringify({ ...pantryPayload, name: 'x'.repeat(81) });
    expect.assertions(3);
    try {
      toRemoteFields(opFor({ payload: tooLong }));
    } catch (error) {
      expect(error).toBeInstanceOf(ApiError);
      expect((error as ApiError).status).toBe(400);
      expect(isTransient(error)).toBe(false);
    }
  });

  it('rejects a payload that is not JSON', () => {
    expect(() => toRemoteFields(opFor({ payload: 'not json' }))).toThrow(ApiError);
  });
});

describe('toRemoteDoc and fromRemoteData', () => {
  it('round-trips an upsert', () => {
    const doc = toRemoteDoc(opFor({}), 5);
    expect(doc).toEqual({
      entity: 'pantry',
      id: 'a',
      item: pantryPayload,
      updatedAt: 1_000,
      lastOpId: OP_ID,
      serverUpdatedAtMs: 5,
    });

    const data = { ...toRemoteFields(opFor({})), serverUpdatedAt: { toMillis: () => 5 } };
    expect(fromRemoteData('pantry', 'a', data)).toEqual(doc);
  });

  it('reads a tombstone', () => {
    const data = { deleted: true, updatedAt: 3, lastOpId: OP_ID, serverUpdatedAt: { toMillis: () => 9 } };
    expect(fromRemoteData('pantry', 'a', data)).toEqual({
      entity: 'pantry',
      id: 'a',
      item: null,
      updatedAt: 3,
      lastOpId: OP_ID,
      serverUpdatedAtMs: 9,
    });
  });

  it('returns null for invalid docs, which the pull skips', () => {
    const valid = { ...toRemoteFields(opFor({})), serverUpdatedAt: { toMillis: () => 5 } };
    expect(fromRemoteData('pantry', 'a', { ...valid, unit: 'lb' })).toBeNull();
    expect(fromRemoteData('pantry', 'a', { ...valid, lastOpId: 'short' })).toBeNull();
    expect(fromRemoteData('pantry', 'a', { ...valid, serverUpdatedAt: null })).toBeNull();
    expect(fromRemoteData('shopping', 'a', valid)).toBeNull();
  });
});

describe('mapFirestoreError', () => {
  it.each([
    ['firestore/unavailable', undefined],
    ['firestore/deadline-exceeded', undefined],
    ['firestore/aborted', 503],
    ['firestore/resource-exhausted', 429],
    ['firestore/internal', 500],
    ['firestore/unknown', 500],
    ['firestore/unauthenticated', 401],
    ['firestore/permission-denied', 403],
    ['firestore/invalid-argument', 400],
    ['firestore/failed-precondition', 400],
  ])('maps %s to status %s', (code, status) => {
    const mapped = mapFirestoreError({ code, message: 'boom' });
    expect(mapped).toBeInstanceOf(ApiError);
    expect((mapped as ApiError).status).toBe(status);
    expect((mapped as ApiError).message).toBe('boom');
  });

  it('keeps retry decisions in line with the table', () => {
    const transient = ['unavailable', 'deadline-exceeded', 'aborted', 'resource-exhausted', 'internal', 'unknown'];
    for (const code of transient) expect(isTransient(mapFirestoreError({ code: `firestore/${code}` }))).toBe(true);
    for (const code of ['permission-denied', 'invalid-argument', 'failed-precondition']) {
      expect(isTransient(mapFirestoreError({ code: `firestore/${code}` }))).toBe(false);
    }
  });

  it('passes through errors without a known code', () => {
    const plain = new Error('network');
    expect(mapFirestoreError(plain)).toBe(plain);
    const unknownCode = { code: 'firestore/not-found' };
    expect(mapFirestoreError(unknownCode)).toBe(unknownCode);
    const apiError = new ApiError('x', 401);
    expect(mapFirestoreError(apiError)).toBe(apiError);
  });
});
