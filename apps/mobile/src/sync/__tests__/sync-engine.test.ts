import { backoffDelay } from '@/sync/backoff';
import { FakeRemote } from '@/sync/fake-remote';
import { MemoryOutbox } from '@/sync/memory-outbox';
import { MemoryReplica } from '@/sync/memory-replica';
import { MAX_ATTEMPTS, PULL_OVERLAP_MS, SyncEngine, type SyncEngineDeps } from '@/sync/sync-engine';
import { ApiError, type OutboxOp, type RemoteApi, type RemoteDoc, type Session } from '@/sync/types';
import type { PantryItem } from '@/domain/types';

let clock = 1_000;
let seq = 0;

function pantryItem(id: string, updatedAt = clock, overrides: Partial<PantryItem> = {}): PantryItem {
  return {
    id,
    name: 'Rice',
    category: 'grains',
    quantity: 1,
    minQuantity: 0,
    unit: 'kg',
    expiresOn: null,
    updatedAt,
    ...overrides,
  };
}

function op(entityId: string, updatedAt = clock, kind: OutboxOp['kind'] = 'upsert'): OutboxOp {
  seq++;
  return {
    id: `op-${seq}`,
    entity: 'pantry',
    entityId,
    kind,
    payload: kind === 'upsert' ? JSON.stringify(pantryItem(entityId, updatedAt)) : null,
    attempts: 0,
    nextAttemptAt: 0,
    status: 'pending',
    lastError: null,
    // A delete is stored with its createdAt as the version, so give it a realistic time.
    createdAt: kind === 'delete' ? updatedAt : seq,
  };
}

const session = (token: string | null = 'valid', refreshed: string | null = 'fresh'): Session => ({
  getToken: jest.fn(async () => token),
  refresh: jest.fn(async () => refreshed),
});

function setup(api: RemoteApi, overrides: Partial<SyncEngineDeps> = {}) {
  const outbox = new MemoryOutbox();
  const replica = new MemoryReplica(outbox);
  const engine = new SyncEngine({
    outbox,
    api,
    replica,
    session: session(),
    isOnline: async () => true,
    isLowPowerMode: () => false,
    now: () => clock,
    random: () => 1, // deterministic: always the full backoff cap
    backoff: { baseMs: 1_000, maxMs: 60_000 },
    ...overrides,
  });
  /** Queues an op the way a local write does: the row is saved and the op is queued. */
  const queue = (queued: OutboxOp) => {
    outbox.add(queued);
    const key = `pantry:${queued.entityId}`;
    if (queued.payload) replica.rows.set(key, JSON.parse(queued.payload));
    else replica.rows.delete(key);
  };
  return { outbox, replica, engine, queue };
}

/** Fails the first `n` requests, then delegates. */
function flaky(
  n: number,
  inner: RemoteApi,
  error = new ApiError('timeout'),
): RemoteApi & { calls: number; pull: jest.Mock } {
  const api = {
    calls: 0,
    async push(o: OutboxOp, token: string) {
      api.calls++;
      if (api.calls <= n) throw error;
      return inner.push(o, token);
    },
    pull: jest.fn((sinceMs: number, token: string) => inner.pull(sinceMs, token)),
  };
  return api;
}

beforeEach(() => {
  clock = 1_000;
  seq = 0;
});

describe('backoff', () => {
  it('doubles up to the cap and applies jitter', () => {
    const opts = { baseMs: 1_000, maxMs: 10_000 };
    expect([1, 2, 3, 4, 5].map((a) => backoffDelay(a, () => 1, opts))).toEqual([1000, 2000, 4000, 8000, 10000]);
    expect(backoffDelay(3, () => 0.5, opts)).toBe(2000);
  });
});

describe('SyncEngine', () => {
  it('pushes queued ops in order and empties the outbox', async () => {
    const remote = new FakeRemote();
    const { outbox, engine, queue } = setup(remote);
    queue(op('a'));
    queue(op('b'));

    expect(await engine.flush()).toEqual({ pushed: 2, pulled: 0, retrying: 0, failed: 0 });
    expect(outbox.ops).toHaveLength(0);
    expect([...remote.docs.keys()]).toEqual(['pantry:a', 'pantry:b']);
  });

  it('does nothing offline or in low power mode, and keeps the queue', async () => {
    const remote = new FakeRemote();
    const offline = setup(remote, { isOnline: async () => false });
    offline.queue(op('a'));
    expect((await offline.engine.flush()).skipped).toBe('offline');

    const lowPower = setup(remote, { isLowPowerMode: () => true });
    lowPower.queue(op('a'));
    expect((await lowPower.engine.flush()).skipped).toBe('low-power');

    expect(remote.requests).toBe(0);
    expect(offline.outbox.ops).toHaveLength(1);
  });

  it('schedules a retry with backoff on a transient error and stops the run', async () => {
    const api = flaky(1, new FakeRemote());
    const { outbox, engine, queue } = setup(api);
    queue(op('a'));
    queue(op('b'));

    expect(await engine.flush()).toEqual({ pushed: 0, pulled: 0, retrying: 1, failed: 0 });
    expect(outbox.ops[0]).toMatchObject({ attempts: 1, nextAttemptAt: clock + 1_000, lastError: 'timeout' });
    expect(api.calls).toBe(1);

    // Not due yet: 'a' is waiting, 'b' is a different item and goes through.
    expect(await engine.flush()).toEqual({ pushed: 1, pulled: 0, retrying: 0, failed: 0 });

    clock += 1_000;
    expect(await engine.flush()).toEqual({ pushed: 1, pulled: 0, retrying: 0, failed: 0 });
    expect(outbox.ops).toHaveLength(0);
  });

  it('never sends a newer change to an item before an older one that is waiting to retry', async () => {
    const api = flaky(1, new FakeRemote());
    const { outbox, engine, queue } = setup(api);
    queue(op('a', 1));
    queue(op('a', 2));

    await engine.flush();
    expect((await outbox.due(clock)).map((o) => o.id)).toEqual([]);
    clock += 1_000;
    expect((await outbox.due(clock)).map((o) => o.id)).toEqual(['op-1', 'op-2']);
  });

  it('does not retry client errors', async () => {
    const api = flaky(1, new FakeRemote(), new ApiError('Unprocessable', 422));
    const { outbox, engine, queue } = setup(api);
    queue(op('a'));
    queue(op('b'));

    expect(await engine.flush()).toEqual({ pushed: 1, pulled: 0, retrying: 0, failed: 1 });
    expect(outbox.ops).toEqual([expect.objectContaining({ id: 'op-1', status: 'failed' })]);
  });

  it('gives up after MAX_ATTEMPTS', async () => {
    const api = flaky(Infinity, new FakeRemote());
    const { engine, queue } = setup(api);
    queue({ ...op('a'), attempts: MAX_ATTEMPTS - 1 });

    expect(await engine.flush()).toEqual({ pushed: 0, pulled: 0, retrying: 0, failed: 1 });
  });

  it('refreshes an expired token once and retries the same op', async () => {
    const remote = new FakeRemote({ validToken: (t) => t === 'fresh' });
    const s = session('expired', 'fresh');
    const { engine, queue } = setup(remote, { session: s });
    queue(op('a'));
    queue(op('b'));

    expect(await engine.flush()).toEqual({ pushed: 2, pulled: 0, retrying: 0, failed: 0 });
    expect(s.refresh).toHaveBeenCalledTimes(1);
  });

  it('stops when the refresh token is gone', async () => {
    const remote = new FakeRemote({ validToken: () => false });
    const { outbox, engine, queue } = setup(remote, { session: session('expired', null) });
    queue(op('a'));

    expect((await engine.flush()).skipped).toBe('signed-out');
    expect(outbox.ops).toHaveLength(1);
  });

  it('shares one run between concurrent flushes', async () => {
    const remote = new FakeRemote();
    const { engine, queue } = setup(remote);
    queue(op('a'));

    const [first, second] = await Promise.all([engine.flush(), engine.flush()]);
    expect(first).toBe(second);
    // One push and one pull: a single run, not two.
    expect(remote.requests).toBe(2);
  });
});

describe('SyncEngine pull', () => {
  function remoteDoc(id: string, updatedAt: number, serverUpdatedAtMs: number, item: PantryItem | null = pantryItem(id, updatedAt)): RemoteDoc {
    return { entity: 'pantry', id, item, updatedAt, lastOpId: `remote-${id}-${updatedAt}`, serverUpdatedAtMs };
  }

  it('applies remote docs without queueing outbox ops', async () => {
    const remote = new FakeRemote();
    remote.putFromAnotherDevice(remoteDoc('x', 50, 0));
    const { outbox, replica, engine } = setup(remote);

    const result = await engine.flush();

    expect(result).toEqual({ pushed: 0, pulled: 1, retrying: 0, failed: 0 });
    expect(replica.rows.get('pantry:x')).toEqual(pantryItem('x', 50));
    expect(outbox.ops).toHaveLength(0);
  });

  it('applies a remote tombstone as a delete', async () => {
    const remote = new FakeRemote();
    const { replica, engine } = setup(remote);
    replica.rows.set('pantry:x', pantryItem('x', 50));
    remote.putFromAnotherDevice(remoteDoc('x', 60, 0, null));

    expect((await engine.flush()).pulled).toBe(1);
    expect(replica.rows.has('pantry:x')).toBe(false);
  });

  it('never overwrites an entity that has a local op', async () => {
    const remote = new FakeRemote();
    remote.putFromAnotherDevice(remoteDoc('a', 900, 0, pantryItem('a', 900, { quantity: 9 })));
    remote.putFromAnotherDevice(remoteDoc('b', 900, 0, pantryItem('b', 900, { quantity: 9 })));
    const { outbox, replica, engine, queue } = setup(remote);
    // `a` waits for its backoff to end; `b` gave up. Neither is due, but both are unsent edits.
    queue({ ...op('a', 100), attempts: 1, nextAttemptAt: clock + 10_000 });
    queue({ ...op('b', 100), attempts: MAX_ATTEMPTS, status: 'failed' });

    const result = await engine.flush();

    expect(result.pulled).toBe(0);
    expect(replica.rows.get('pantry:a')).toEqual(pantryItem('a', 100));
    expect(replica.rows.get('pantry:b')).toEqual(pantryItem('b', 100));
    expect(outbox.ops).toHaveLength(2);
  });

  it('asks from cursor minus overlap and advances the cursor', async () => {
    const api = {
      push: jest.fn(),
      pull: jest.fn(async () => [remoteDoc('x', 5, 150_000), remoteDoc('y', 5, 120_000)]),
    };
    const { replica, engine } = setup(api);
    replica.cursor = 100_000;

    await engine.flush();

    expect(api.pull).toHaveBeenCalledWith(100_000 - PULL_OVERLAP_MS, 'valid');
    expect(replica.cursor).toBe(150_000);
  });

  it('keeps the cursor when nothing newer arrives', async () => {
    const api = { push: jest.fn(), pull: jest.fn(async () => [remoteDoc('x', 5, 90_000)]) };
    const { replica, engine } = setup(api);
    replica.cursor = 100_000;

    await engine.flush();

    expect(replica.cursor).toBe(100_000);
  });

  it('does not pull while an op waits for retry', async () => {
    const api = flaky(1, new FakeRemote());
    const { engine, queue } = setup(api);
    queue(op('a'));

    expect((await engine.flush()).retrying).toBe(1);
    expect(api.pull).not.toHaveBeenCalled();
  });

  it('applies the newer remote version when a push is stale', async () => {
    const remote = new FakeRemote();
    remote.putFromAnotherDevice(remoteDoc('a', 500, 0, pantryItem('a', 500, { quantity: 7 })));
    const { outbox, replica, engine, queue } = setup(remote);
    queue(op('a', 100));

    const result = await engine.flush();

    expect(result).toEqual({ pushed: 1, pulled: 1, retrying: 0, failed: 0 });
    expect(outbox.ops).toHaveLength(0);
    expect(replica.rows.get('pantry:a')).toEqual(pantryItem('a', 500, { quantity: 7 }));
  });

  it('applies a stale version before a later delete of the same item, without resurrecting it', async () => {
    const remote = new FakeRemote();
    remote.putFromAnotherDevice(remoteDoc('a', 500, 0, pantryItem('a', 500, { quantity: 7 })));
    const pull = jest.fn().mockRejectedValue(new ApiError('boom', 500));
    const api: RemoteApi = { push: (queued, token) => remote.push(queued, token), pull };
    const { replica, engine, queue } = setup(api);
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    queue(op('a', 100));
    // The delete is queued after the upsert, so it is the later op for `a`.
    const deleteOp = op('a', 600, 'delete');
    queue(deleteOp);

    await engine.flush();

    expect(replica.rows.has('pantry:a')).toBe(false);
  });

  it('a newer edit clears a failed op so the item syncs again', async () => {
    const remote = new FakeRemote();
    const { outbox, replica, engine } = setup(remote);
    outbox.enqueue({ ...op('a', 100), attempts: MAX_ATTEMPTS, status: 'failed' });
    outbox.enqueue(op('a', 200));
    expect(outbox.ops).toHaveLength(1);

    await engine.flush();
    expect(outbox.ops).toHaveLength(0);

    remote.putFromAnotherDevice(remoteDoc('a', 900, 0, pantryItem('a', 900, { quantity: 9 })));
    await engine.flush();
    expect(replica.rows.get('pantry:a')).toEqual(pantryItem('a', 900, { quantity: 9 }));
  });

  it('refreshes once on a 401 from pull', async () => {
    const pull = jest
      .fn()
      .mockRejectedValueOnce(new ApiError('Unauthorized', 401))
      .mockResolvedValueOnce([remoteDoc('x', 5, 10)]);
    const s = session('expired', 'fresh');
    const { replica, engine } = setup({ push: jest.fn(), pull }, { session: s });

    const result = await engine.flush();

    expect(s.refresh).toHaveBeenCalledTimes(1);
    expect(pull).toHaveBeenNthCalledWith(2, 0, 'fresh');
    expect(result.pulled).toBe(1);
    expect(replica.rows.has('pantry:x')).toBe(true);
  });

  it('stops as signed out when the refresh for a pull fails', async () => {
    const pull = jest.fn().mockRejectedValue(new ApiError('Unauthorized', 401));
    const { engine } = setup({ push: jest.fn(), pull }, { session: session('expired', null) });

    expect((await engine.flush()).skipped).toBe('signed-out');
  });

  it('ignores a failed pull and reports only the outbox state', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    const pull = jest.fn().mockRejectedValue(new ApiError('boom', 500));
    const { engine } = setup({ push: jest.fn(), pull });

    expect(await engine.flush()).toEqual({ pushed: 0, pulled: 0, retrying: 0, failed: 0 });
  });
});

describe('FakeRemote contract', () => {
  it('re-applying the same op is a no-op', async () => {
    const remote = new FakeRemote();
    const queued = op('a');
    expect(await remote.push(queued, 't')).toEqual({ status: 'applied' });
    const stored = remote.docs.get('pantry:a');

    expect(await remote.push(queued, 't')).toEqual({ status: 'stale', current: stored });
    expect(remote.docs.get('pantry:a')).toBe(stored);
  });

  it('ignores an older write arriving late', async () => {
    const remote = new FakeRemote();
    await remote.push(op('a', 200), 't');
    const late = await remote.push(op('a', 100), 't');
    expect(remote.docs.get('pantry:a')!.updatedAt).toBe(200);
    expect(late.status).toBe('stale');
  });

  it('breaks a tie between equal updatedAt by op id', async () => {
    const remote = new FakeRemote();
    const first = op('a', 200);
    const second = { ...op('a', 200), id: 'zzz' };
    await remote.push(first, 't');
    expect((await remote.push(second, 't')).status).toBe('applied');
    expect(remote.docs.get('pantry:a')!.lastOpId).toBe('zzz');
  });

  it('stores a delete as a tombstone and pull returns only docs after the cursor', async () => {
    const remote = new FakeRemote();
    await remote.push(op('a', 100), 't');
    await remote.push(op('a', 150, 'delete'), 't');
    await remote.push(op('b', 100), 't');

    expect(remote.docs.get('pantry:a')!.item).toBeNull();
    const all = await remote.pull(0, 't');
    expect(all).toHaveLength(2);
    expect((await remote.pull(all[0].serverUpdatedAtMs, 't')).map((doc) => doc.id)).toEqual(['b']);
  });
});
