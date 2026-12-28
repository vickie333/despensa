import type { SQLiteDatabase } from 'expo-sqlite';

import { type AccountState, assertAccountTransition, isAccountState } from '@/account/account-state';
import type { AccountProfile, AccountSnapshot, AccountStore } from '@/account/account-types';
import { type EntityRef, planMerge } from '@/account/merge-plan';
import type { RemoteDoc } from '@/sync/types';

import {
  deleteRemoteItem,
  enqueue,
  listPantry,
  listShopping,
  outboxCounts,
  PULL_CURSOR_KEY,
  queueAllRows,
  writeRemoteItem,
} from './database';
import { inTransaction, queueWrite } from './write-queue';

/** The account lives in `sync_meta`, so it needs no schema migration. */
export const STATE_KEY = 'account_state';
const UID_KEY = 'account_uid';
const PROFILE_KEY = 'account_profile';
/** The account being combined with. It is not this phone's account until the combining ends. */
const MERGING_PROFILE_KEY = 'merging_profile';
const DELETION_FAILED_KEY = 'deletion_failed';
const ANONYMOUS_DOCS_DELETED_KEY = 'anonymous_docs_deleted';
const INVITE_DISMISSED_KEY = 'account_invite_dismissed';
/** The anonymous user the phone's rows were last queued for. */
const GUEST_UID_KEY = 'guest_uid';
const FLAG_SET = '1';

/** The account the phone's data belongs to. */
interface AccountOwner {
  uid: string;
  profile: AccountProfile;
}

async function readMeta(db: SQLiteDatabase, key: string): Promise<string | null> {
  const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM sync_meta WHERE key = ?', [key]);
  return row?.value ?? null;
}

async function writeMeta(db: SQLiteDatabase, key: string, value: string): Promise<void> {
  await db.runAsync('INSERT OR REPLACE INTO sync_meta (key, value) VALUES (?, ?)', [key, value]);
}

async function deleteMeta(db: SQLiteDatabase, key: string): Promise<void> {
  await db.runAsync('DELETE FROM sync_meta WHERE key = ?', [key]);
}

/** An unknown state is read as `expired`, which never uploads or deletes. */
function parseState(value: string | null): AccountState {
  if (value === null) return 'guest';
  if (isAccountState(value)) return value;
  console.warn('[account] unknown account state:', value);
  return 'expired';
}

function parseProfile(value: string | null): AccountProfile | null {
  if (value === null) return null;
  try {
    const { googleId, name, email } = JSON.parse(value) as Partial<Record<keyof AccountProfile, unknown>>;
    if (typeof googleId === 'string' && typeof name === 'string' && typeof email === 'string') {
      return { googleId, name, email };
    }
  } catch {
    // Falls through to the warning below.
  }
  console.warn('[account] ignored an invalid stored profile');
  return null;
}

/** The uid and the profile are only written together, so they describe the same account. */
async function writeOwner(txn: SQLiteDatabase, { uid, profile }: AccountOwner): Promise<void> {
  await writeMeta(txn, UID_KEY, uid);
  await writeMeta(txn, PROFILE_KEY, JSON.stringify(profile));
  await deleteMeta(txn, MERGING_PROFILE_KEY);
}

/** The only writer of the account state. */
async function transitionAccount(txn: SQLiteDatabase, to: AccountState, owner?: AccountOwner): Promise<void> {
  const from = parseState(await readMeta(txn, STATE_KEY));
  if (from === to) return;
  assertAccountTransition(from, to);

  await writeMeta(txn, STATE_KEY, to);
  if (owner) await writeOwner(txn, owner);
}

/** Queues every local row again, for a cloud copy that may be missing some of them. */
async function requeueAllRows(txn: SQLiteDatabase): Promise<void> {
  await txn.runAsync(`DELETE FROM outbox WHERE kind = 'upsert' OR status = 'failed'`);
  await queueAllRows(txn);
  await writeMeta(txn, PULL_CURSOR_KEY, '0');
}

async function countRows(db: SQLiteDatabase): Promise<number> {
  const row = await db.getFirstAsync<{ count: number }>(
    'SELECT (SELECT COUNT(*) FROM pantry_items) + (SELECT COUNT(*) FROM shopping_items) AS count',
  );
  return row?.count ?? 0;
}

async function linkAccount(txn: SQLiteDatabase, owner: AccountOwner): Promise<void> {
  await deleteMeta(txn, ANONYMOUS_DOCS_DELETED_KEY);
  await transitionAccount(txn, 'linked', owner);
}

/** Empties the phone. The state is left for `transitionAccount`, and a closed invite stays closed. */
async function clearPhoneData(txn: SQLiteDatabase): Promise<void> {
  await txn.runAsync('DELETE FROM pantry_items');
  await txn.runAsync('DELETE FROM shopping_items');
  await txn.runAsync('DELETE FROM outbox');
  await txn.runAsync('DELETE FROM sync_meta WHERE key NOT IN (?, ?)', [STATE_KEY, INVITE_DISMISSED_KEY]);
}

async function readLocallyDeletedIds(txn: SQLiteDatabase): Promise<EntityRef[]> {
  return txn.getAllAsync<EntityRef>(`SELECT entity, entity_id AS id FROM outbox WHERE kind = 'delete'`);
}

/** Combines the phone's rows with the account's docs, following `planMerge`. */
async function mergeIntoPhone(txn: SQLiteDatabase, remoteDocs: RemoteDoc[]): Promise<void> {
  const plan = planMerge({
    localPantry: await listPantry(txn),
    localShopping: await listShopping(txn),
    locallyDeletedIds: await readLocallyDeletedIds(txn),
    remoteDocs,
  });
  const now = Date.now();

  for (const removed of plan.removeLocal) await deleteRemoteItem(txn, removed);

  // Deletes still have to reach the account. Upserts are queued again from the rows that are left.
  await txn.runAsync(`DELETE FROM outbox WHERE kind = 'upsert'`);
  await txn.runAsync(`UPDATE outbox SET status = 'pending', attempts = 0, next_attempt_at = ?`, [now]);
  await queueAllRows(txn);
  for (const { entity, id, updatedAt } of plan.removeRemote) {
    // The delete has to be newer than the version it replaces, or the server refuses it.
    await enqueue(txn, entity, id, 'delete', null, Math.max(now, updatedAt + 1));
  }

  // Not queued: the account already has these docs.
  for (const doc of plan.addLocal) await writeRemoteItem(txn, doc);
  await writeMeta(txn, PULL_CURSOR_KEY, String(plan.cursorMs));
}

export function sqliteAccountStore(db: SQLiteDatabase): AccountStore {
  const moveTo = (to: AccountState) => inTransaction(db, (txn) => transitionAccount(txn, to));

  return {
    async read(): Promise<AccountSnapshot> {
      return {
        state: parseState(await readMeta(db, STATE_KEY)),
        uid: await readMeta(db, UID_KEY),
        profile: parseProfile(await readMeta(db, PROFILE_KEY)),
        mergingProfile: parseProfile(await readMeta(db, MERGING_PROFILE_KEY)),
        anonymousDocsDeleted: (await readMeta(db, ANONYMOUS_DOCS_DELETED_KEY)) === FLAG_SET,
        deletionFailed: (await readMeta(db, DELETION_FAILED_KEY)) === FLAG_SET,
        inviteDismissed: (await readMeta(db, INVITE_DISMISSED_KEY)) === FLAG_SET,
      };
    },

    beginConnecting: () => moveTo('connecting'),
    // No uid yet: until the pantries are combined, this phone's data is not the account's.
    beginMerging: (profile) =>
      inTransaction(db, async (txn) => {
        await writeMeta(txn, MERGING_PROFILE_KEY, JSON.stringify(profile));
        await transitionAccount(txn, 'merging');
      }),
    beginLeaving: () => moveTo('leaving'),
    beginDeleting: () =>
      inTransaction(db, async (txn) => {
        await deleteMeta(txn, DELETION_FAILED_KEY);
        await transitionAccount(txn, 'deleting');
      }),
    markExpired: () => moveTo('expired'),

    markAnonymousDocsDeleted: () => queueWrite(() => writeMeta(db, ANONYMOUS_DOCS_DELETED_KEY, FLAG_SET)),

    // The database can outlive the anonymous login: a backup restores one and not the other.
    // Queued deletes are kept: under the same uid, a dropped one would bring its item back.
    prepareGuestUpload: (uid) =>
      inTransaction(db, async (txn) => {
        if ((await readMeta(txn, GUEST_UID_KEY)) === uid) return;
        await txn.runAsync(`DELETE FROM outbox WHERE kind = 'upsert'`);
        await queueAllRows(txn);
        await writeMeta(txn, PULL_CURSOR_KEY, '0');
        await writeMeta(txn, GUEST_UID_KEY, uid);
      }),

    // The rows may have been sent under another uid: after a restore from a backup, the database
    // comes back but the anonymous login does not. Sending them again changes nothing.
    finishFirstLink: (profile, uid) =>
      inTransaction(db, async (txn) => {
        await requeueAllRows(txn);
        await linkAccount(txn, { uid, profile });
      }),

    finishLink: (profile, uid) => inTransaction(db, (txn) => linkAccount(txn, { uid, profile })),

    cancelConnecting: () =>
      inTransaction(db, async (txn) => {
        const wasLinked = (await readMeta(txn, UID_KEY)) !== null;
        if ((await readMeta(txn, ANONYMOUS_DOCS_DELETED_KEY)) === FLAG_SET) {
          await requeueAllRows(txn);
          await deleteMeta(txn, ANONYMOUS_DOCS_DELETED_KEY);
        }
        await transitionAccount(txn, wasLinked ? 'expired' : 'guest');
      }),

    finishMerge: (remoteDocs, profile, uid) =>
      inTransaction(db, async (txn) => {
        await mergeIntoPhone(txn, remoteDocs);
        await deleteMeta(txn, ANONYMOUS_DOCS_DELETED_KEY);
        // It may be another account: a failed deletion of the previous one is not its own.
        await deleteMeta(txn, DELETION_FAILED_KEY);
        await transitionAccount(txn, 'linked', { uid, profile });
      }),

    failDeleting: () =>
      inTransaction(db, async (txn) => {
        await requeueAllRows(txn);
        await writeMeta(txn, DELETION_FAILED_KEY, FLAG_SET);
        await transitionAccount(txn, 'linked');
      }),

    clearAndBecomeGuest: () =>
      inTransaction(db, async (txn) => {
        await clearPhoneData(txn);
        await transitionAccount(txn, 'guest');
      }),

    clearAndFinishLink: (profile, uid) =>
      inTransaction(db, async (txn) => {
        await clearPhoneData(txn);
        await transitionAccount(txn, 'linked', { uid, profile });
      }),

    dismissInvite: () => queueWrite(() => writeMeta(db, INVITE_DISMISSED_KEY, FLAG_SET)),
    dismissDeletionFailure: () => queueWrite(() => deleteMeta(db, DELETION_FAILED_KEY)),

    async countUnsynced() {
      // Without a uid the pantries were never combined and the anonymous docs may be gone,
      // so this phone can hold the only copy of every row, queued or not.
      if ((await readMeta(db, UID_KEY)) === null) return { count: await countRows(db), onlyCopy: true };
      const { pending, failed } = await outboxCounts(db);
      return { count: pending + failed, onlyCopy: false };
    },
  };
}
