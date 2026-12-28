// The SQL runs on Node's own SQLite.
/// <reference types="node" />
import type { SQLiteDatabase } from 'expo-sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

import { sqliteAccountStore } from '@/data/account-store';
import {
  deletePantryItem,
  listPantry,
  migrate,
  outboxCounts,
  retryNow,
  savePantryItem,
  sqliteOutbox,
  sqliteReplica,
} from '@/data/database';
import { inTransaction } from '@/data/write-queue';
import type { PantryItem } from '@/domain/types';
import type { RemoteDoc } from '@/sync/types';

// eslint-disable-next-line @typescript-eslint/no-require-imports -- jest.mock factories must use require
jest.mock('expo-crypto', () => ({ randomUUID: () => require('node:crypto').randomUUID() }));

let folder: string;
let connections: DatabaseSync[];

/**
 * A database file as `expo-sqlite` opens it: each exclusive transaction has its own connection,
 * no connection waits for a lock, and other work can run between two statements.
 */
function connect(): SQLiteDatabase {
  const sqlite = new DatabaseSync(join(folder, 'test.db'), { timeout: 0 });
  connections.push(sqlite);
  const nextTurn = () => new Promise((resolve) => setImmediate(resolve));
  const database = {
    execAsync: async (sql: string) => {
      await nextTurn();
      sqlite.exec(sql);
    },
    runAsync: async (sql: string, params: SQLInputValue[] = []) => {
      await nextTurn();
      return sqlite.prepare(sql).run(...params);
    },
    getAllAsync: async (sql: string, params: SQLInputValue[] = []) => {
      await nextTurn();
      return sqlite.prepare(sql).all(...params);
    },
    getFirstAsync: async (sql: string, params: SQLInputValue[] = []) => {
      await nextTurn();
      return sqlite.prepare(sql).get(...params) ?? null;
    },
    withExclusiveTransactionAsync: async (work: (txn: SQLiteDatabase) => Promise<void>) => {
      const txn = connect();
      await txn.execAsync('BEGIN');
      try {
        await work(txn);
        await txn.execAsync('COMMIT');
      } catch (error) {
        await txn.execAsync('ROLLBACK');
        throw error;
      }
    },
  };
  return database as unknown as SQLiteDatabase;
}

const item = (id: string, name = id): PantryItem => ({
  id,
  name,
  category: 'other',
  quantity: 1,
  minQuantity: 0,
  unit: 'un',
  expiresOn: null,
  updatedAt: 10,
});

const remoteDoc = (id: string): RemoteDoc => ({
  entity: 'pantry',
  id,
  item: item(id),
  updatedAt: 10,
  lastOpId: 'op',
  serverUpdatedAtMs: 10,
});

async function setup() {
  const db = connect();
  await migrate(db);
  await savePantryItem(db, item('milk'));
  const pantryIds = async () => (await listPantry(db)).map(({ id }) => id).sort();
  return { db, pantryIds };
}

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'despensa-'));
  connections = [];
});
afterEach(() => {
  for (const connection of connections) connection.close();
  rmSync(folder, { recursive: true });
});

describe('writes that start at the same time', () => {
  it('keeps what the user saves and deletes while a download is applied', async () => {
    const { db, pantryIds } = await setup();

    await Promise.all([
      sqliteReplica(db).apply([remoteDoc('rice'), remoteDoc('beans')]),
      savePantryItem(db, item('eggs')),
      deletePantryItem(db, 'milk'),
    ]);

    expect(await pantryIds()).toEqual(['beans', 'eggs', 'rice']);
    expect(await outboxCounts(db)).toEqual({ pending: 2, failed: 0 });
  });

  it('keeps what the user saves while the whole pantry is queued again', async () => {
    const { db, pantryIds } = await setup();

    await Promise.all([sqliteAccountStore(db).prepareGuestUpload('uid'), savePantryItem(db, item('eggs'))]);

    expect(await pantryIds()).toEqual(['eggs', 'milk']);
    expect(await outboxCounts(db)).toEqual({ pending: 2, failed: 0 });
  });

  it('keeps every write made outside a transaction while one is writing', async () => {
    const { db, pantryIds } = await setup();
    const store = sqliteAccountStore(db);
    const outbox = sqliteOutbox(db);
    const replica = sqliteReplica(db);
    await savePantryItem(db, item('rice'));
    const [sent, refused] = await outbox.due(Date.now());
    let writes: Promise<unknown> = Promise.resolve();

    await inTransaction(db, async (txn) => {
      await txn.runAsync(`DELETE FROM pantry_items WHERE id = 'milk'`);
      // Started, not awaited: they wait for this transaction.
      writes = Promise.allSettled([
        outbox.markDone(sent.id),
        outbox.markRetry(refused.id, 1, 0, 'offline'),
        outbox.markFailed(refused.id, 'refused'),
        retryNow(db),
        replica.setCursor(500),
        store.dismissInvite(),
        store.markAnonymousDocsDeleted(),
        store.dismissDeletionFailure(),
      ]).then((results) => results.map(({ status }) => status));
      // Long enough for a write that does not wait to find the database locked.
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    expect(await writes).toEqual(Array(8).fill('fulfilled'));
    expect(await pantryIds()).toEqual(['rice']);
    expect(await outboxCounts(db)).toEqual({ pending: 1, failed: 0 });
    expect(await replica.getCursor()).toBe(500);
    expect(await store.read()).toMatchObject({ inviteDismissed: true, anonymousDocsDeleted: true });
  });

  it('goes on after a write that fails', async () => {
    const { db, pantryIds } = await setup();
    const invalid = { ...item('broken'), name: null } as unknown as PantryItem;

    const [failed, saved] = await Promise.allSettled([savePantryItem(db, invalid), savePantryItem(db, item('eggs'))]);

    expect(failed.status).toBe('rejected');
    expect(saved.status).toBe('fulfilled');
    expect(await pantryIds()).toEqual(['eggs', 'milk']);
  });
});
