import * as Crypto from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';

import { clampName } from '@/domain/clamp';
import { autoItemId } from '@/domain/names';
import { capQuantity } from '@/domain/shopping';
import type { PantryItem, ShoppingItem } from '@/domain/types';
import { planApply } from '@/sync/apply-rule';
import { selectDue } from '@/sync/select-due';
import type { EntityType, LocalReplica, OutboxOp, OutboxStore, RemoteDoc } from '@/sync/types';

import { inTransaction, queueWrite } from './write-queue';

export const DATABASE_NAME = 'despensa.db';
const SCHEMA_VERSION = 2;

/** Runs on open (SQLiteProvider onInit). Uses PRAGMA user_version to apply each migration once. */
export async function migrate(db: SQLiteDatabase): Promise<void> {
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  const version = row?.user_version ?? 0;
  if (version >= SCHEMA_VERSION) return;

  if (version < 1) await migrateToVersion1(db);
  if (version < 2) await migrateToVersion2(db);
}

/** The first schema: tables only. A new install starts with an empty pantry. */
async function migrateToVersion1(db: SQLiteDatabase): Promise<void> {
  await db.execAsync(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS pantry_items (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      quantity REAL NOT NULL,
      min_quantity REAL NOT NULL DEFAULT 0,
      unit TEXT NOT NULL,
      expires_on TEXT,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS shopping_items (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      quantity REAL NOT NULL,
      unit TEXT NOT NULL,
      checked INTEGER NOT NULL DEFAULT 0,
      source TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS outbox (
      id TEXT PRIMARY KEY NOT NULL,
      entity TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      payload TEXT,
      attempts INTEGER NOT NULL DEFAULT 0,
      next_attempt_at INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      last_error TEXT,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS outbox_status ON outbox (status, created_at);
    PRAGMA user_version = 1;
  `);
}

/**
 * Firestore sync. In one transaction:
 * - adds the `sync_meta` table (the pull cursor lives there);
 * - drops the old outbox, whose ops targeted the simulated backend;
 * - gives automatic shopping items their fixed ids;
 * - trims names and quantities to the limits Firestore enforces;
 * - queues an upsert for every local row, so existing data is uploaded once.
 * On a new install the tables are empty, so nothing is queued.
 */
async function migrateToVersion2(db: SQLiteDatabase): Promise<void> {
  await inTransaction(db, async (txn) => {
    await createSyncMeta(txn);
    // Clamp first: auto ids are built from the name, so they must use the trimmed one.
    await clampLegacyRows(txn);
    await fixAutoItemIds(txn);
    await queueAllRows(txn);
    await txn.execAsync(`PRAGMA user_version = ${SCHEMA_VERSION}`);
  });
}

async function createSyncMeta(txn: SQLiteDatabase): Promise<void> {
  await txn.execAsync(`
    CREATE TABLE IF NOT EXISTS sync_meta (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);
    DELETE FROM outbox;
  `);
}

async function fixAutoItemIds(txn: SQLiteDatabase): Promise<void> {
  const autoRows = await txn.getAllAsync<ShoppingRow>(`SELECT * FROM shopping_items WHERE source = 'auto'`);
  for (const row of autoRows) {
    const fixedId = autoItemId(row.name, row.unit as ShoppingItem['unit']);
    if (fixedId === row.id) continue;
    const taken = await txn.getFirstAsync('SELECT 1 FROM shopping_items WHERE id = ?', [fixedId]);
    if (taken) await txn.runAsync('DELETE FROM shopping_items WHERE id = ?', [row.id]);
    else await txn.runAsync('UPDATE shopping_items SET id = ? WHERE id = ?', [fixedId, row.id]);
  }
}

/** Legacy rows may exceed the limits in `firestore.rules`; Firestore would reject them. */
async function clampLegacyRows(txn: SQLiteDatabase): Promise<void> {
  const pantryRows = await txn.getAllAsync<PantryRow>('SELECT * FROM pantry_items');
  for (const row of pantryRows) {
    await txn.runAsync('UPDATE pantry_items SET name = ?, quantity = ?, min_quantity = ? WHERE id = ?', [
      clampName(row.name),
      capQuantity(row.quantity),
      capQuantity(row.min_quantity),
      row.id,
    ]);
  }
  const shoppingRows = await txn.getAllAsync<ShoppingRow>('SELECT * FROM shopping_items');
  for (const row of shoppingRows) {
    await txn.runAsync('UPDATE shopping_items SET name = ?, quantity = ? WHERE id = ?', [
      clampName(row.name),
      capQuantity(row.quantity),
      row.id,
    ]);
  }
}

export async function queueAllRows(txn: SQLiteDatabase): Promise<void> {
  const pantryRows = await txn.getAllAsync<PantryRow>('SELECT * FROM pantry_items');
  for (const row of pantryRows) {
    await enqueue(txn, 'pantry', row.id, 'upsert', JSON.stringify(toPantryItem(row)));
  }
  const shoppingRows = await txn.getAllAsync<ShoppingRow>('SELECT * FROM shopping_items');
  for (const row of shoppingRows) {
    await enqueue(txn, 'shopping', row.id, 'upsert', JSON.stringify(toShoppingItem(row)));
  }
}

// ---------- Pantry ----------

interface PantryRow {
  id: string;
  name: string;
  category: string;
  quantity: number;
  min_quantity: number;
  unit: string;
  expires_on: string | null;
  updated_at: number;
}

const toPantryItem = (row: PantryRow): PantryItem => ({
  id: row.id,
  name: row.name,
  category: row.category as PantryItem['category'],
  quantity: row.quantity,
  minQuantity: row.min_quantity,
  unit: row.unit as PantryItem['unit'],
  expiresOn: row.expires_on,
  updatedAt: row.updated_at,
});

export async function listPantry(db: SQLiteDatabase): Promise<PantryItem[]> {
  const rows = await db.getAllAsync<PantryRow>('SELECT * FROM pantry_items');
  return rows.map(toPantryItem);
}

function writePantryRow(db: SQLiteDatabase, item: PantryItem) {
  return db.runAsync(
    `INSERT OR REPLACE INTO pantry_items
       (id, name, category, quantity, min_quantity, unit, expires_on, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [item.id, item.name, item.category, item.quantity, item.minQuantity, item.unit, item.expiresOn, item.updatedAt],
  );
}

/** Saves the item and queues it for sync in the same transaction: both happen or neither. */
export function savePantryItem(db: SQLiteDatabase, item: PantryItem): Promise<void> {
  return inTransaction(db, async (txn) => {
    await writePantryRow(txn, item);
    await enqueue(txn, 'pantry', item.id, 'upsert', JSON.stringify(item));
  });
}

export function deletePantryItem(db: SQLiteDatabase, id: string): Promise<void> {
  return inTransaction(db, async (txn) => {
    await txn.runAsync('DELETE FROM pantry_items WHERE id = ?', [id]);
    await enqueue(txn, 'pantry', id, 'delete', null);
  });
}

// ---------- Shopping list ----------

interface ShoppingRow {
  id: string;
  name: string;
  quantity: number;
  unit: string;
  checked: number;
  source: string;
  updated_at: number;
}

const toShoppingItem = (row: ShoppingRow): ShoppingItem => ({
  id: row.id,
  name: row.name,
  quantity: row.quantity,
  unit: row.unit as ShoppingItem['unit'],
  checked: row.checked === 1,
  source: row.source as ShoppingItem['source'],
  updatedAt: row.updated_at,
});

export async function listShopping(db: SQLiteDatabase): Promise<ShoppingItem[]> {
  const rows = await db.getAllAsync<ShoppingRow>('SELECT * FROM shopping_items ORDER BY checked, name');
  return rows.map(toShoppingItem);
}

function writeShoppingRow(db: SQLiteDatabase, item: ShoppingItem) {
  return db.runAsync(
    `INSERT OR REPLACE INTO shopping_items (id, name, quantity, unit, checked, source, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [item.id, item.name, item.quantity, item.unit, item.checked ? 1 : 0, item.source, item.updatedAt],
  );
}

/** Replaces the whole list, queuing only the rows that changed. */
export function replaceShopping(
  db: SQLiteDatabase,
  previous: ShoppingItem[],
  next: ShoppingItem[],
): Promise<void> {
  const before = new Map(previous.map((item) => [item.id, item]));
  const nextIds = new Set(next.map((item) => item.id));
  return inTransaction(db, async (txn) => {
    for (const item of previous) {
      if (nextIds.has(item.id)) continue;
      await txn.runAsync('DELETE FROM shopping_items WHERE id = ?', [item.id]);
      await enqueue(txn, 'shopping', item.id, 'delete', null);
    }
    for (const item of next) {
      if (JSON.stringify(before.get(item.id)) === JSON.stringify(item)) continue;
      await writeShoppingRow(txn, item);
      await enqueue(txn, 'shopping', item.id, 'upsert', JSON.stringify(item));
    }
  });
}

// ---------- Outbox ----------

/**
 * Adds a change to the queue. Older ops for the same item that were never
 * sent, and ops that gave up, are dropped: only the latest state needs to reach the server.
 * Ops waiting for a retry are kept, since the server may have applied them.
 */
export async function enqueue(
  db: SQLiteDatabase,
  entity: EntityType,
  entityId: string,
  kind: OutboxOp['kind'],
  payload: string | null,
  /** The version of a delete. Defaults to now. */
  createdAt?: number,
) {
  const now = Date.now();
  await db.runAsync(
    // A failed op will never be retried and the new op carries the full newer state, so drop it too.
    `DELETE FROM outbox WHERE entity = ? AND entity_id = ? AND ((status = 'pending' AND attempts = 0) OR status = 'failed')`,
    [entity, entityId],
  );
  await db.runAsync(
    `INSERT INTO outbox (id, entity, entity_id, kind, payload, next_attempt_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [Crypto.randomUUID(), entity, entityId, kind, payload, now, createdAt ?? now],
  );
}

interface OutboxRow {
  id: string;
  entity: string;
  entity_id: string;
  kind: string;
  payload: string | null;
  attempts: number;
  next_attempt_at: number;
  status: string;
  last_error: string | null;
  created_at: number;
}

const toOp = (row: OutboxRow): OutboxOp => ({
  id: row.id,
  entity: row.entity as EntityType,
  entityId: row.entity_id,
  kind: row.kind as OutboxOp['kind'],
  payload: row.payload,
  attempts: row.attempts,
  nextAttemptAt: row.next_attempt_at,
  status: row.status as OutboxOp['status'],
  lastError: row.last_error,
  createdAt: row.created_at,
});

export interface OutboxCounts {
  pending: number;
  failed: number;
}

export async function outboxCounts(db: SQLiteDatabase): Promise<OutboxCounts> {
  const row = await db.getFirstAsync<{ pending: number; failed: number }>(
    `SELECT
       COALESCE(SUM(status = 'pending'), 0) AS pending,
       COALESCE(SUM(status = 'failed'), 0) AS failed
     FROM outbox`,
  );
  return { pending: row?.pending ?? 0, failed: row?.failed ?? 0 };
}

export function sqliteOutbox(db: SQLiteDatabase): OutboxStore {
  return {
    async due(now) {
      const rows = await db.getAllAsync<OutboxRow>(
        `SELECT * FROM outbox WHERE status = 'pending' ORDER BY created_at`,
      );
      return selectDue(rows.map(toOp), now);
    },
    async markDone(id) {
      await queueWrite(() => db.runAsync('DELETE FROM outbox WHERE id = ?', [id]));
    },
    async markRetry(id, attempts, nextAttemptAt, error) {
      await queueWrite(() =>
        db.runAsync('UPDATE outbox SET attempts = ?, next_attempt_at = ?, last_error = ? WHERE id = ?', [
          attempts,
          nextAttemptAt,
          error,
          id,
        ]),
      );
    },
    async markFailed(id, error) {
      await queueWrite(() =>
        db.runAsync(`UPDATE outbox SET status = 'failed', last_error = ? WHERE id = ?`, [error, id]),
      );
    },
  };
}

/**
 * Manual "retry now": waiting ops are due immediately and ops that gave up
 * go back in the queue with a fresh attempt count.
 */
export async function retryNow(db: SQLiteDatabase): Promise<void> {
  await queueWrite(() =>
    db.runAsync(
      `UPDATE outbox
         SET attempts = CASE WHEN status = 'failed' THEN 0 ELSE attempts END,
             status = 'pending',
             next_attempt_at = ?`,
      [Date.now()],
    ),
  );
}

// ---------- Pull (remote changes into SQLite) ----------

export const PULL_CURSOR_KEY = 'pull_cursor_ms';

async function readLocalItem(db: SQLiteDatabase, entity: EntityType, id: string): Promise<PantryItem | ShoppingItem | null> {
  if (entity === 'pantry') {
    const row = await db.getFirstAsync<PantryRow>('SELECT * FROM pantry_items WHERE id = ?', [id]);
    return row ? toPantryItem(row) : null;
  }
  const row = await db.getFirstAsync<ShoppingRow>('SELECT * FROM shopping_items WHERE id = ?', [id]);
  return row ? toShoppingItem(row) : null;
}

async function hasLocalOp(db: SQLiteDatabase, entity: EntityType, id: string): Promise<boolean> {
  const row = await db.getFirstAsync('SELECT 1 FROM outbox WHERE entity = ? AND entity_id = ? LIMIT 1', [entity, id]);
  return row !== null;
}

// BEGIN applyRemote helpers (G3: nothing here may touch the outbox)
export async function deleteRemoteItem(txn: SQLiteDatabase, doc: Pick<RemoteDoc, 'entity' | 'id'>): Promise<void> {
  if (doc.entity === 'pantry') await txn.runAsync('DELETE FROM pantry_items WHERE id = ?', [doc.id]);
  else await txn.runAsync('DELETE FROM shopping_items WHERE id = ?', [doc.id]);
}

/** Writes the item of a remote doc. Never touches the outbox (G3). */
export async function writeRemoteItem(txn: SQLiteDatabase, doc: RemoteDoc): Promise<void> {
  if (doc.entity === 'pantry') await writePantryRow(txn, doc.item as PantryItem);
  else await writeShoppingRow(txn, doc.item as ShoppingItem);
}
// END applyRemote helpers

/** Applies docs from the server to SQLite. It only writes the item tables, never the outbox. */
export function sqliteReplica(db: SQLiteDatabase): LocalReplica {
  return {
    async getCursor() {
      const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM sync_meta WHERE key = ?', [
        PULL_CURSOR_KEY,
      ]);
      return row ? Number(row.value) : 0;
    },

    async setCursor(ms) {
      await queueWrite(() =>
        db.runAsync('INSERT OR REPLACE INTO sync_meta (key, value) VALUES (?, ?)', [PULL_CURSOR_KEY, String(ms)]),
      );
    },

    // BEGIN applyRemote
    async apply(docs: RemoteDoc[]) {
      let changed = 0;
      await inTransaction(db, async (txn) => {
        for (const doc of docs) {
          const local = await readLocalItem(txn, doc.entity, doc.id);
          const action = planApply(local, doc, await hasLocalOp(txn, doc.entity, doc.id));
          if (action === 'skip') continue;

          if (action === 'delete') await deleteRemoteItem(txn, doc);
          else await writeRemoteItem(txn, doc);
          changed++;
        }
      });
      return changed;
    },
    // END applyRemote
  };
}
