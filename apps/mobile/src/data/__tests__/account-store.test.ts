// The SQL runs on Node's own SQLite.
/// <reference types="node" />
import type { SQLiteDatabase } from 'expo-sqlite';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

import type { AccountProfile } from '@/account/account-types';
import { sqliteAccountStore, STATE_KEY } from '@/data/account-store';
import {
  deletePantryItem,
  listPantry,
  listShopping,
  migrate,
  PULL_CURSOR_KEY,
  savePantryItem,
  writeRemoteItem,
} from '@/data/database';
import type { PantryItem, ShoppingItem } from '@/domain/types';
import type { RemoteDoc } from '@/sync/types';

// eslint-disable-next-line @typescript-eslint/no-require-imports -- jest.mock factories must use require
jest.mock('expo-crypto', () => ({ randomUUID: () => require('node:crypto').randomUUID() }));

/** The part of `expo-sqlite` the store uses, on a real in-memory SQLite, so its SQL runs. */
function memoryDatabase(): SQLiteDatabase {
  const sqlite = new DatabaseSync(':memory:');
  const database = {
    execAsync: async (sql: string) => sqlite.exec(sql),
    runAsync: async (sql: string, params: SQLInputValue[] = []) => sqlite.prepare(sql).run(...params),
    getAllAsync: async (sql: string, params: SQLInputValue[] = []) => sqlite.prepare(sql).all(...params),
    getFirstAsync: async (sql: string, params: SQLInputValue[] = []) => sqlite.prepare(sql).get(...params) ?? null,
    withExclusiveTransactionAsync: async (work: (txn: unknown) => Promise<void>) => {
      sqlite.exec('BEGIN');
      try {
        await work(database);
        sqlite.exec('COMMIT');
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
  };
  return database as unknown as SQLiteDatabase;
}

const ANA: AccountProfile = { googleId: 'google-ana', name: 'Ana Torres', email: 'ana.torres@example.com' };
const BEA: AccountProfile = { googleId: 'google-bea', name: 'Bea Ruiz', email: 'bea.ruiz@example.com' };
const NOW = 1_000_000;
const BREAD: ShoppingItem = {
  id: 'bread',
  name: 'Bread',
  quantity: 1,
  unit: 'un',
  checked: false,
  source: 'manual',
  updatedAt: 10,
};

function pantryItem(id: string, name: string, updatedAt = 10): PantryItem {
  return { id, name, category: 'other', quantity: 1, minQuantity: 0, unit: 'L', expiresOn: null, updatedAt };
}

function remoteDoc(item: PantryItem, serverUpdatedAtMs = item.updatedAt): RemoteDoc {
  return { entity: 'pantry', id: item.id, item, updatedAt: item.updatedAt, lastOpId: 'op', serverUpdatedAtMs };
}

const remoteBread: RemoteDoc = {
  entity: 'shopping',
  id: BREAD.id,
  item: BREAD,
  updatedAt: BREAD.updatedAt,
  lastOpId: 'op',
  serverUpdatedAtMs: BREAD.updatedAt,
};

interface QueuedOp {
  entity_id: string;
  kind: 'upsert' | 'delete';
  status: string;
  attempts: number;
  next_attempt_at: number;
  created_at: number;
}

async function setup() {
  const db = memoryDatabase();
  await migrate(db);
  const store = sqliteAccountStore(db);

  const queued = () =>
    db.getAllAsync<QueuedOp>('SELECT * FROM outbox ORDER BY kind, entity_id', []);
  const queuedIds = async () => (await queued()).map((op) => `${op.kind} ${op.entity_id}`);
  const cursor = async () => {
    const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM sync_meta WHERE key = ?', [
      PULL_CURSOR_KEY,
    ]);
    return row?.value ?? null;
  };
  const metaKeys = async () => {
    const rows = await db.getAllAsync<{ key: string }>('SELECT key FROM sync_meta ORDER BY key', []);
    return rows.map((row) => row.key);
  };
  const pantryIds = async () => (await listPantry(db)).map((item) => item.id).sort();
  const link = async (profile = ANA, uid = 'uid-ana') => {
    await store.beginConnecting();
    await store.finishLink(profile, uid);
  };
  return { db, store, queued, queuedIds, cursor, metaKeys, pantryIds, link };
}

beforeEach(() => {
  jest.spyOn(Date, 'now').mockReturnValue(NOW);
});
afterEach(() => {
  jest.restoreAllMocks();
});

describe('the stored account', () => {
  it('keeps the uid and the profile of one account while combining with another', async () => {
    const { store, link } = await setup();
    await link(ANA, 'uid-ana');
    await store.markExpired();
    await store.beginConnecting();

    await store.beginMerging(BEA);
    expect(await store.read()).toMatchObject({ uid: 'uid-ana', profile: ANA, mergingProfile: BEA });

    await store.markExpired();
    expect(await store.read()).toMatchObject({ uid: 'uid-ana', profile: ANA });

    await store.beginConnecting();
    await store.beginMerging(BEA);
    await store.finishMerge([], BEA, 'uid-bea');
    expect(await store.read()).toMatchObject({
      state: 'linked',
      uid: 'uid-bea',
      profile: BEA,
      mergingProfile: null,
    });
  });

  it('has no account yet when a guest is combining', async () => {
    const { store } = await setup();
    await store.beginConnecting();
    await store.beginMerging(BEA);

    expect(await store.read()).toMatchObject({ uid: null, profile: null, mergingProfile: BEA });
  });

  it.each(['finishFirstLink', 'finishLink', 'clearAndFinishLink'] as const)('%s drops the combining account', async (finish) => {
    const { store, link } = await setup();
    await link();
    await store.markExpired();
    await store.beginConnecting();
    await store.beginMerging(BEA);
    await store.markExpired();
    await store.beginConnecting();

    await store[finish](BEA, 'uid-bea');

    expect(await store.read()).toMatchObject({ uid: 'uid-bea', profile: BEA, mergingProfile: null });
  });
});

describe('finishMerge', () => {
  /** A phone with its own items and pending deletes, about to take in the account's. */
  async function merge() {
    const phone = await setup();
    const { db, store } = phone;
    // `milk-phone` is newer than the account's milk; `eggs-phone` is older than the account's eggs.
    await savePantryItem(db, pantryItem('milk-phone', 'Milk', 50));
    await savePantryItem(db, pantryItem('eggs-phone', 'Eggs', 5));
    await savePantryItem(db, pantryItem('rice', 'Rice'));
    await deletePantryItem(db, 'gone');
    await db.runAsync(`UPDATE outbox SET attempts = 3, next_attempt_at = ?, status = 'failed' WHERE entity_id = 'gone'`, [
      NOW * 2,
    ]);
    await store.beginConnecting();
    await store.beginMerging(ANA);

    await store.finishMerge(
      [
        // Newer than this phone's clock, so the delete has to be newer still.
        remoteDoc(pantryItem('milk-account', 'Milk', 20), 900),
        remoteDoc(pantryItem('eggs-account', 'Eggs', 30), 800),
        remoteDoc(pantryItem('gone', 'Oil'), 700),
      ],
      ANA,
      'uid-ana',
    );
    return phone;
  }

  it('keeps the newest side of each product and adds what the phone lacked', async () => {
    const { pantryIds, store } = await merge();

    expect(await pantryIds()).toEqual(['eggs-account', 'milk-phone', 'rice']);
    expect(await store.read()).toMatchObject({ state: 'linked', uid: 'uid-ana', profile: ANA });
  });

  it('queues one upsert per local row, the kept deletes and the losing account docs', async () => {
    const { queuedIds } = await merge();

    // `eggs-account` came from the account, so it is not sent back.
    expect(await queuedIds()).toEqual(['delete gone', 'delete milk-account', 'upsert milk-phone', 'upsert rice']);
  });

  it('makes a queued delete due again', async () => {
    const { queued } = await merge();

    const gone = (await queued()).find((op) => op.entity_id === 'gone');
    expect(gone).toMatchObject({ kind: 'delete', status: 'pending', attempts: 0, next_attempt_at: NOW });
  });

  it('moves the pull cursor to the newest doc', async () => {
    const { cursor } = await merge();

    expect(await cursor()).toBe('900');
  });

  it('dates a delete after the version it removes', async () => {
    const { db, store, queued } = await setup();
    await savePantryItem(db, pantryItem('milk-phone', 'Milk', NOW * 3));
    await store.beginConnecting();
    await store.beginMerging(ANA);

    await store.finishMerge([remoteDoc(pantryItem('milk-account', 'Milk', NOW * 2))], ANA, 'uid-ana');

    const removal = (await queued()).find((op) => op.entity_id === 'milk-account');
    expect(removal).toMatchObject({ kind: 'delete', created_at: NOW * 2 + 1 });
  });
});

describe('linking', () => {
  /** A guest whose rows the outbox no longer holds, as after a restore from a backup. */
  async function connectingGuest() {
    const phone = await setup();
    await writeRemoteItem(phone.db, remoteDoc(pantryItem('milk', 'Milk')));
    await writeRemoteItem(phone.db, remoteBread);
    await phone.db.runAsync(`INSERT INTO sync_meta (key, value) VALUES (?, '500')`, [PULL_CURSOR_KEY]);
    await phone.store.beginConnecting();
    return phone;
  }

  it('queues every row on a first link', async () => {
    const { store, queuedIds, cursor } = await connectingGuest();

    await store.finishFirstLink(ANA, 'uid-ana');

    expect(await queuedIds()).toEqual(['upsert bread', 'upsert milk']);
    expect(await cursor()).toBe('0');
    expect(await store.read()).toMatchObject({ state: 'linked', uid: 'uid-ana', profile: ANA });
  });

  it('leaves the queue alone when the same account signs in again', async () => {
    const { store, queuedIds, cursor } = await connectingGuest();

    await store.finishLink(ANA, 'uid-ana');

    expect(await queuedIds()).toEqual([]);
    expect(await cursor()).toBe('500');
  });
});

describe('a guest whose anonymous user changed', () => {
  /** A guest whose rows are all in the cloud: nothing queued and the cursor moved on. */
  async function syncedGuest(storedUid: string | null = 'uid-old') {
    const phone = await setup();
    if (storedUid) await phone.store.prepareGuestUpload(storedUid);
    await writeRemoteItem(phone.db, remoteDoc(pantryItem('milk', 'Milk')));
    await writeRemoteItem(phone.db, remoteBread);
    await phone.db.runAsync(`INSERT OR REPLACE INTO sync_meta (key, value) VALUES (?, '500')`, [PULL_CURSOR_KEY]);
    return phone;
  }

  it('queues every row once and downloads from the start', async () => {
    const { store, queuedIds, cursor } = await syncedGuest();

    await store.prepareGuestUpload('uid-new');

    expect(await queuedIds()).toEqual(['upsert bread', 'upsert milk']);
    expect(await cursor()).toBe('0');
  });

  it('leaves the queue and the cursor alone for the same user', async () => {
    const { store, queuedIds, cursor } = await syncedGuest();

    await store.prepareGuestUpload('uid-old');

    expect(await queuedIds()).toEqual([]);
    expect(await cursor()).toBe('500');
  });

  it('queues every row once when no user was remembered', async () => {
    const { store, queued, cursor } = await syncedGuest(null);

    await store.prepareGuestUpload('uid-new');
    const firstQueue = await queued();
    await store.prepareGuestUpload('uid-new');

    expect(firstQueue.map((op) => op.entity_id)).toEqual(['bread', 'milk']);
    expect(await queued()).toEqual(firstQueue);
    expect(await cursor()).toBe('0');
  });

  it('keeps a waiting and a failed delete', async () => {
    const { db, store, queued, queuedIds } = await syncedGuest();
    await deletePantryItem(db, 'gone-waiting');
    await deletePantryItem(db, 'gone-failed');
    await db.runAsync(`UPDATE outbox SET status = 'failed' WHERE entity_id = 'gone-failed'`);

    await store.prepareGuestUpload('uid-new');

    expect(await queuedIds()).toEqual([
      'delete gone-failed',
      'delete gone-waiting',
      'upsert bread',
      'upsert milk',
    ]);
    expect((await queued()).find((op) => op.entity_id === 'gone-failed')).toMatchObject({ status: 'failed' });
  });

  it('remembers nothing when queueing fails', async () => {
    const { db, store, queuedIds, cursor } = await syncedGuest();
    await db.execAsync(
      `CREATE TRIGGER refuse_outbox BEFORE INSERT ON outbox BEGIN SELECT RAISE(ABORT, 'disk full'); END`,
    );

    await expect(store.prepareGuestUpload('uid-new')).rejects.toThrow('disk full');
    expect(await cursor()).toBe('500');

    await db.execAsync('DROP TRIGGER refuse_outbox');
    await store.prepareGuestUpload('uid-new');

    expect(await queuedIds()).toEqual(['upsert bread', 'upsert milk']);
  });
});

describe('what only this phone has', () => {
  it('counts the pending and failed changes of a phone with an account', async () => {
    const { db, store, link } = await setup();
    await writeRemoteItem(db, remoteDoc(pantryItem('synced', 'Rice')));
    await link();
    expect(await store.countUnsynced()).toEqual({ count: 0, onlyCopy: false });

    await savePantryItem(db, pantryItem('milk', 'Milk'));
    await savePantryItem(db, pantryItem('eggs', 'Eggs'));
    await db.runAsync(`UPDATE outbox SET status = 'failed' WHERE entity_id = 'eggs'`);

    expect(await store.countUnsynced()).toEqual({ count: 2, onlyCopy: false });
  });

  it('counts every row of a phone whose pantry never reached an account', async () => {
    const { db, store } = await setup();
    await writeRemoteItem(db, remoteDoc(pantryItem('milk', 'Milk')));
    await writeRemoteItem(db, remoteBread);
    await store.beginConnecting();
    await store.beginMerging(ANA);
    await store.markExpired();

    expect(await store.countUnsynced()).toEqual({ count: 2, onlyCopy: true });
  });
});

describe('uploading again', () => {
  async function connectingWithRows() {
    const phone = await setup();
    // A row the server already has: nothing queued for it.
    await writeRemoteItem(phone.db, remoteDoc(pantryItem('synced', 'Rice')));
    await phone.db.runAsync(`INSERT INTO sync_meta (key, value) VALUES (?, '500')`, [PULL_CURSOR_KEY]);
    await phone.store.beginConnecting();
    return phone;
  }

  it('queues every row when a cancelled sign-in had deleted the anonymous docs', async () => {
    const { store, queuedIds, cursor } = await connectingWithRows();
    await store.markAnonymousDocsDeleted();

    await store.cancelConnecting();

    expect(await queuedIds()).toEqual(['upsert synced']);
    expect(await cursor()).toBe('0');
    expect(await store.read()).toMatchObject({ state: 'guest', anonymousDocsDeleted: false });
  });

  it('queues nothing when a cancelled sign-in had deleted none', async () => {
    const { store, queuedIds, cursor } = await connectingWithRows();

    await store.cancelConnecting();

    expect(await queuedIds()).toEqual([]);
    expect(await cursor()).toBe('500');
  });

  it('queues every row after a failed deletion and remembers it', async () => {
    const { db, store, queuedIds, cursor, link } = await setup();
    await writeRemoteItem(db, remoteDoc(pantryItem('synced', 'Rice')));
    await link();
    await store.beginDeleting();

    await store.failDeleting();

    expect(await queuedIds()).toEqual(['upsert synced']);
    expect(await cursor()).toBe('0');
    expect(await store.read()).toMatchObject({ state: 'linked', deletionFailed: true });
  });

  it('forgets a failed deletion when dismissed or tried again', async () => {
    const { store, link } = await setup();
    await link();
    await store.beginDeleting();
    await store.failDeleting();

    await store.dismissDeletionFailure();
    expect((await store.read()).deletionFailed).toBe(false);

    await store.beginDeleting();
    await store.failDeleting();
    await store.markExpired();
    await store.beginConnecting();
    await store.finishLink(ANA, 'uid-ana');
    await store.beginDeleting();
    expect((await store.read()).deletionFailed).toBe(false);
  });
});

describe('a failed deletion, at the next sign-in', () => {
  async function expiredAfterFailedDeletion() {
    const phone = await setup();
    await phone.link();
    await phone.store.beginDeleting();
    await phone.store.failDeleting();
    await phone.store.markExpired();
    await phone.store.beginConnecting();
    return phone;
  }

  it('is not carried over to the account the phone is combined with', async () => {
    const { store } = await expiredAfterFailedDeletion();
    await store.beginMerging(BEA);

    await store.finishMerge([], BEA, 'uid-bea');

    expect((await store.read()).deletionFailed).toBe(false);
  });

  it('is still shown to the same account', async () => {
    const { store } = await expiredAfterFailedDeletion();

    await store.finishLink(ANA, 'uid-ana');

    expect((await store.read()).deletionFailed).toBe(true);
  });
});

describe('clearing the phone', () => {
  async function failedDeletionWithData() {
    const phone = await setup();
    const { db, store, link } = phone;
    await writeRemoteItem(db, remoteBread);
    await savePantryItem(db, pantryItem('milk', 'Milk'));
    await store.dismissInvite();
    await link();
    await store.beginDeleting();
    await store.failDeleting();
    return phone;
  }

  async function expectNoDataLeft({ db, pantryIds, queuedIds }: Awaited<ReturnType<typeof setup>>) {
    expect(await pantryIds()).toEqual([]);
    expect(await listShopping(db)).toEqual([]);
    expect(await queuedIds()).toEqual([]);
  }

  it('leaves a guest with only the dismissed invite', async () => {
    const phone = await failedDeletionWithData();
    await phone.store.beginDeleting();

    await phone.store.clearAndBecomeGuest();

    await expectNoDataLeft(phone);
    // An exact list: a pull cursor left behind would hide older docs from the next account.
    expect(await phone.metaKeys()).toEqual(['account_invite_dismissed', STATE_KEY]);
    expect(await phone.store.read()).toEqual({
      state: 'guest',
      uid: null,
      profile: null,
      mergingProfile: null,
      anonymousDocsDeleted: false,
      deletionFailed: false,
      inviteDismissed: true,
    });
  });

  it('leaves a recreated account with only the dismissed invite', async () => {
    const phone = await failedDeletionWithData();
    await phone.store.markExpired();
    await phone.store.beginConnecting();

    await phone.store.clearAndFinishLink(BEA, 'uid-bea');

    await expectNoDataLeft(phone);
    expect(await phone.metaKeys()).toEqual(['account_invite_dismissed', 'account_profile', STATE_KEY, 'account_uid']);
    expect(await phone.store.read()).toMatchObject({
      state: 'linked',
      uid: 'uid-bea',
      profile: BEA,
      deletionFailed: false,
    });
  });
});
