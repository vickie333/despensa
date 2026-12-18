import * as Crypto from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';

import type { PantryItem, ShoppingItem } from '@/domain/types';
import { selectDue } from '@/sync/select-due';
import type { EntityType, OutboxOp, OutboxStore } from '@/sync/types';

import { seedPantry } from './seed';

export const DATABASE_NAME = 'despensa.db';
const SCHEMA_VERSION = 1;

/** Runs on open (SQLiteProvider onInit). Uses PRAGMA user_version to apply each migration once. */
export async function migrate(db: SQLiteDatabase): Promise<void> {
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  const version = row?.user_version ?? 0;
  if (version >= SCHEMA_VERSION) return;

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
  `);

  const now = Date.now();
  for (const item of seedPantry(new Date(now), () => Crypto.randomUUID())) {
    await writePantryRow(db, item);
  }
  await db.execAsync(`PRAGMA user_version = ${SCHEMA_VERSION}`);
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
  return db.withExclusiveTransactionAsync(async (txn) => {
    await writePantryRow(txn, item);
    await enqueue(txn, 'pantry', item.id, 'upsert', JSON.stringify(item));
  });
}

export function deletePantryItem(db: SQLiteDatabase, id: string): Promise<void> {
  return db.withExclusiveTransactionAsync(async (txn) => {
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

/** Replaces the whole list, queuing only the rows that changed. */
export function replaceShopping(
  db: SQLiteDatabase,
  previous: ShoppingItem[],
  next: ShoppingItem[],
): Promise<void> {
  const before = new Map(previous.map((item) => [item.id, item]));
  const nextIds = new Set(next.map((item) => item.id));
  return db.withExclusiveTransactionAsync(async (txn) => {
    for (const item of previous) {
      if (nextIds.has(item.id)) continue;
      await txn.runAsync('DELETE FROM shopping_items WHERE id = ?', [item.id]);
      await enqueue(txn, 'shopping', item.id, 'delete', null);
    }
    for (const item of next) {
      if (JSON.stringify(before.get(item.id)) === JSON.stringify(item)) continue;
      await txn.runAsync(
        `INSERT OR REPLACE INTO shopping_items (id, name, quantity, unit, checked, source, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [item.id, item.name, item.quantity, item.unit, item.checked ? 1 : 0, item.source, item.updatedAt],
      );
      await enqueue(txn, 'shopping', item.id, 'upsert', JSON.stringify(item));
    }
  });
}

// ---------- Outbox ----------

/**
 * Adds a change to the queue. Older ops for the same item that were never
 * sent are dropped: only the latest state needs to reach the server.
 * Ops already attempted are kept, since the server may have applied them.
 */
async function enqueue(
  db: SQLiteDatabase,
  entity: EntityType,
  entityId: string,
  kind: OutboxOp['kind'],
  payload: string | null,
) {
  const now = Date.now();
  await db.runAsync(
    `DELETE FROM outbox WHERE entity = ? AND entity_id = ? AND status = 'pending' AND attempts = 0`,
    [entity, entityId],
  );
  await db.runAsync(
    `INSERT INTO outbox (id, entity, entity_id, kind, payload, next_attempt_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [Crypto.randomUUID(), entity, entityId, kind, payload, now, now],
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
      await db.runAsync('DELETE FROM outbox WHERE id = ?', [id]);
    },
    async markRetry(id, attempts, nextAttemptAt, error) {
      await db.runAsync(
        'UPDATE outbox SET attempts = ?, next_attempt_at = ?, last_error = ? WHERE id = ?',
        [attempts, nextAttemptAt, error, id],
      );
    },
    async markFailed(id, error) {
      await db.runAsync(`UPDATE outbox SET status = 'failed', last_error = ? WHERE id = ?`, [error, id]);
    },
  };
}

/**
 * Manual "retry now": waiting ops are due immediately and ops that gave up
 * go back in the queue with a fresh attempt count.
 */
export async function retryNow(db: SQLiteDatabase): Promise<void> {
  await db.runAsync(
    `UPDATE outbox
       SET attempts = CASE WHEN status = 'failed' THEN 0 ELSE attempts END,
           status = 'pending',
           next_attempt_at = ?`,
    [Date.now()],
  );
}
