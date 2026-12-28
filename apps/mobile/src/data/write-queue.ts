import type { SQLiteDatabase } from 'expo-sqlite';

import { createSerialQueue } from './serial-queue';

/**
 * Runs the writes one at a time, in the order they were asked for.
 *
 * Each exclusive transaction of `expo-sqlite` has its own connection, and SQLite refuses a write
 * ("database is locked") while another connection is writing. Without the queue, an item saved
 * while a sync writes could be lost. A busy timeout is not enough: a transaction that reads first
 * is refused at once when another one wrote in between.
 *
 * Inside a transaction, write with its `txn`. A write queued there would wait for itself forever.
 */
export const queueWrite = createSerialQueue();

/** All of `work` is saved, or none of it. */
export function inTransaction(db: SQLiteDatabase, work: (txn: SQLiteDatabase) => Promise<void>): Promise<void> {
  return queueWrite(() => db.withExclusiveTransactionAsync(work));
}
