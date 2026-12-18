import { backoffDelay } from '@/sync/backoff';
import { FakeRemote } from '@/sync/fake-remote';
import { MemoryOutbox } from '@/sync/memory-outbox';
import { MAX_ATTEMPTS, SyncEngine, type SyncEngineDeps } from '@/sync/sync-engine';
import { ApiError, type OutboxOp, type RemoteApi, type Session } from '@/sync/types';

let clock = 1_000;
let seq = 0;

function op(entityId: string, updatedAt = clock, kind: OutboxOp['kind'] = 'upsert'): OutboxOp {
  seq++;
  return {
    id: `op-${seq}`,
    entity: 'pantry',
    entityId,
    kind,
    payload: kind === 'upsert' ? JSON.stringify({ id: entityId, updatedAt }) : null,
    attempts: 0,
    nextAttemptAt: 0,
    status: 'pending',
    lastError: null,
    createdAt: seq,
  };
}

const session = (token: string | null = 'valid', refreshed: string | null = 'fresh'): Session => ({
  getToken: jest.fn(async () => token),
  refresh: jest.fn(async () => refreshed),
});

function setup(api: RemoteApi, overrides: Partial<SyncEngineDeps> = {}) {
  const outbox = new MemoryOutbox();
  const engine = new SyncEngine({
    outbox,
    api,
    session: session(),
    isOnline: async () => true,
    isLowPowerMode: () => false,
    now: () => clock,
    random: () => 1, // deterministic: always the full backoff cap
    backoff: { baseMs: 1_000, maxMs: 60_000 },
    ...overrides,
  });
  return { outbox, engine };
}

/** Fails the first `n` requests, then delegates. */
function flaky(n: number, inner: RemoteApi, error = new ApiError('timeout')): RemoteApi & { calls: number } {
  const api = {
    calls: 0,
    async push(o: OutboxOp, token: string) {
      api.calls++;
      if (api.calls <= n) throw error;
      return inner.push(o, token);
    },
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
    const { outbox, engine } = setup(remote);
    outbox.add(op('a'));
    outbox.add(op('b'));

    expect(await engine.flush()).toEqual({ pushed: 2, retrying: 0, failed: 0 });
    expect(outbox.ops).toHaveLength(0);
    expect([...remote.entities.keys()]).toEqual(['pantry:a', 'pantry:b']);
  });

  it('does nothing offline or in low power mode, and keeps the queue', async () => {
    const remote = new FakeRemote();
    const offline = setup(remote, { isOnline: async () => false });
    offline.outbox.add(op('a'));
    expect((await offline.engine.flush()).skipped).toBe('offline');

    const lowPower = setup(remote, { isLowPowerMode: () => true });
    lowPower.outbox.add(op('a'));
    expect((await lowPower.engine.flush()).skipped).toBe('low-power');

    expect(remote.requests).toBe(0);
    expect(offline.outbox.ops).toHaveLength(1);
  });

  it('schedules a retry with backoff on a transient error and stops the run', async () => {
    const api = flaky(1, new FakeRemote());
    const { outbox, engine } = setup(api);
    outbox.add(op('a'));
    outbox.add(op('b'));

    expect(await engine.flush()).toEqual({ pushed: 0, retrying: 1, failed: 0 });
    expect(outbox.ops[0]).toMatchObject({ attempts: 1, nextAttemptAt: clock + 1_000, lastError: 'timeout' });
    expect(api.calls).toBe(1);

    // Not due yet: 'a' is waiting, 'b' is a different item and goes through.
    expect(await engine.flush()).toEqual({ pushed: 1, retrying: 0, failed: 0 });

    clock += 1_000;
    expect(await engine.flush()).toEqual({ pushed: 1, retrying: 0, failed: 0 });
    expect(outbox.ops).toHaveLength(0);
  });

  it('never sends a newer change to an item before an older one that is waiting to retry', async () => {
    const api = flaky(1, new FakeRemote());
    const { outbox, engine } = setup(api);
    outbox.add(op('a', 1));
    outbox.add(op('a', 2));

    await engine.flush();
    expect((await outbox.due(clock)).map((o) => o.id)).toEqual([]);
    clock += 1_000;
    expect((await outbox.due(clock)).map((o) => o.id)).toEqual(['op-1', 'op-2']);
  });

  it('does not retry client errors', async () => {
    const api = flaky(1, new FakeRemote(), new ApiError('Unprocessable', 422));
    const { outbox, engine } = setup(api);
    outbox.add(op('a'));
    outbox.add(op('b'));

    expect(await engine.flush()).toEqual({ pushed: 1, retrying: 0, failed: 1 });
    expect(outbox.ops).toEqual([expect.objectContaining({ id: 'op-1', status: 'failed' })]);
  });

  it('gives up after MAX_ATTEMPTS', async () => {
    const api = flaky(Infinity, new FakeRemote());
    const { outbox, engine } = setup(api);
    outbox.add({ ...op('a'), attempts: MAX_ATTEMPTS - 1 });

    expect(await engine.flush()).toEqual({ pushed: 0, retrying: 0, failed: 1 });
  });

  it('refreshes an expired token once and retries the same op', async () => {
    const remote = new FakeRemote({ validToken: (t) => t === 'fresh' });
    const s = session('expired', 'fresh');
    const { outbox, engine } = setup(remote, { session: s });
    outbox.add(op('a'));
    outbox.add(op('b'));

    expect(await engine.flush()).toEqual({ pushed: 2, retrying: 0, failed: 0 });
    expect(s.refresh).toHaveBeenCalledTimes(1);
  });

  it('stops when the refresh token is gone', async () => {
    const remote = new FakeRemote({ validToken: () => false });
    const { outbox, engine } = setup(remote, { session: session('expired', null) });
    outbox.add(op('a'));

    expect((await engine.flush()).skipped).toBe('signed-out');
    expect(outbox.ops).toHaveLength(1);
  });

  it('shares one run between concurrent flushes', async () => {
    const remote = new FakeRemote();
    const { outbox, engine } = setup(remote);
    outbox.add(op('a'));

    const [first, second] = await Promise.all([engine.flush(), engine.flush()]);
    expect(first).toBe(second);
    expect(remote.requests).toBe(1);
  });
});

describe('FakeRemote contract', () => {
  it('applies an op once even if it is retried after a lost response', async () => {
    const remote = new FakeRemote();
    const o = op('a');
    await remote.push(o, 't');
    await remote.push(o, 't');
    expect(remote.appliedOps.size).toBe(1);
  });

  it('ignores an older write arriving late', async () => {
    const remote = new FakeRemote();
    await remote.push(op('a', 200), 't');
    await remote.push(op('a', 100), 't');
    expect(JSON.parse(remote.entities.get('pantry:a')!.payload!).updatedAt).toBe(200);
  });
});
