import { NAME_MAX } from '@despensa/shared';
import NetInfo from '@react-native-community/netinfo';
import * as Crypto from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';
import { create } from 'zustand';

import { createAccountService, type AccountService } from '@/account/account-service';
import { type AccountState, canSync, needsResume } from '@/account/account-state';
import type {
  AccountProfile,
  AccountResult,
  AccountSnapshot,
  AccountStore,
  CloudData,
  SignInOptions,
  UnsyncedData,
} from '@/account/account-types';
import { googleIdentity } from '@/account/google-identity';
import { sqliteAccountStore } from '@/data/account-store';
import {
  deletePantryItem,
  listPantry,
  listShopping,
  outboxCounts,
  replaceShopping,
  retryNow,
  savePantryItem,
  sqliteOutbox,
  sqliteReplica,
} from '@/data/database';
import { createSerialQueue } from '@/data/serial-queue';
import { normalizeName } from '@/domain/names';
import { capQuantity, neededFromPantry, reconcileShoppingList } from '@/domain/shopping';
import type { PantryItem, ShoppingItem, Unit } from '@/domain/types';
import { initFirebase } from '@/sync/firebase';
import { firebaseAccount } from '@/sync/firebase-account';
import { firebaseSession } from '@/sync/firebase-session';
import { FirestoreRemote } from '@/sync/firestore-remote';
import { type FlushResult, SyncEngine } from '@/sync/sync-engine';
import { isLowPowerModeEnabled } from '@modules/power-mode';

export interface SyncState {
  pending: number;
  failed: number;
  syncing: boolean;
  last?: FlushResult;
}

export interface AccountView {
  state: AccountState;
  profile: AccountProfile | null;
  /** An account action is running. */
  busy: boolean;
  inviteDismissed: boolean;
  deletionFailed: boolean;
  /** The deletion passed its deadline, but the server may still finish it. */
  isDeletionRunning: boolean;
}

export type SignOutResult =
  | { status: 'signed-out' }
  | { status: 'failed' }
  /** Data that could not be sent: signing out would lose it. `lowPower` says why. */
  | ({ status: 'unsynced'; lowPower: boolean } & UnsyncedData);

interface AppState {
  db: SQLiteDatabase | null;
  ready: boolean;
  pantry: PantryItem[];
  shopping: ShoppingItem[];
  sync: SyncState;
  account: AccountView;
  /** True only while a deletion the user asked for runs, never during the background checks. */
  isDeletingAccount: boolean;

  init(db: SQLiteDatabase): Promise<void>;
  savePantry(item: PantryItem): Promise<void>;
  consume(id: string, amount?: number): Promise<void>;
  removePantry(id: string): Promise<void>;
  /** One step of a stepper, worked out from the stored value so fast taps add up. */
  adjustPantry(id: string, field: 'quantity' | 'minQuantity', delta: number): Promise<void>;
  addToList(name: string, quantity: number, unit: Unit): Promise<void>;
  /** Adds nothing and resolves to false when the product is already on the list or in the basket. */
  addToListOnce(name: string, quantity: number, unit: Unit): Promise<boolean>;
  toggleListItem(id: string): Promise<void>;
  /** Moves checked items into the pantry and removes them from the list. */
  storeChecked(): Promise<number>;
  /** Sends pending changes, then downloads remote ones. With `force`, waiting and failed ops are sent right away. */
  syncNow(options?: { force?: boolean }): Promise<void>;
  signInWithGoogle(options: SignInOptions): Promise<AccountResult>;
  /** Without `discardUnsynced`, it stops and reports the changes it could not send. */
  signOut(options?: { discardUnsynced?: boolean }): Promise<SignOutResult>;
  deleteAccount(): Promise<AccountResult>;
  dismissAccountInvite(): Promise<void>;
  /** Tries again to finish combining, signing out or deleting. */
  retryAccount(): Promise<void>;
  dismissDeletionFailure(): Promise<void>;
}

/** Created in `init`: they need the open database and the Firebase session. */
let engine: SyncEngine | null = null;
let accountStore: AccountStore | null = null;
let accountService: AccountService | null = null;
let cloudData: CloudData | null = null;

/**
 * The user's edits, one at a time. Each new value is worked out from the one on screen, so a
 * second tap has to wait until the first one is saved and shown.
 */
const queueEdit = createSerialQueue();

/** The sync run in progress, until what it downloaded is on screen. */
let runningFlush: Promise<void> | null = null;
/** Settling what a restart interrupted. Sync and account actions wait for it. */
let restoring: Promise<unknown> = Promise.resolve();
/** Reported by the session during a run, applied after it. */
let lostSession: 'deleted' | 'expired' | null = null;
/** Also reported during a run: a guest whose Firebase user is a Google one. */
let hasSavedLogin = false;

/** Firebase failed to start, so there is nothing to sign in to. */
const ACCOUNT_UNAVAILABLE: AccountResult = { ok: false, reason: 'failed' };

const cleanListName = (name: string) => name.trim().slice(0, NAME_MAX);

/** A product that had run out is bought new, so its old expiry date no longer applies. */
function restock(item: PantryItem, boughtQuantity: number, now: number): PantryItem {
  const hadNoneLeft = item.quantity <= 0;
  return {
    ...item,
    quantity: capQuantity(item.quantity + boughtQuantity),
    expiresOn: hadNoneLeft ? null : item.expiresOn,
    updatedAt: now,
  };
}

const isOnline = async () => (await NetInfo.fetch()).isConnected === true;

const toAccountView = (snapshot: AccountSnapshot, busy: boolean): AccountView => ({
  state: snapshot.state,
  profile: snapshot.profile,
  busy,
  inviteDismissed: snapshot.inviteDismissed,
  deletionFailed: snapshot.deletionFailed,
  isDeletionRunning: snapshot.state === 'deleting' && (cloudData?.hasRunningDelete() ?? false),
});

export const useAppStore = create<AppState>((set, get) => {
  const requireDb = () => {
    const { db } = get();
    if (!db) throw new Error('Database not ready');
    return db;
  };

  /** Recomputes automatic list items from the pantry and saves what changed. */
  const reconcile = async (pantry: PantryItem[]) => {
    const db = requireDb();
    const previous = get().shopping;
    const next = reconcileShoppingList(previous, neededFromPantry(pantry), Date.now());
    await replaceShopping(db, previous, next);
    set({ shopping: await listShopping(db) });
  };

  const afterWrite = async () => {
    const db = requireDb();
    set({ pantry: await listPantry(db) });
    await reconcile(get().pantry);
    void get().syncNow();
  };

  const saveAndShow = async (item: PantryItem) => {
    await savePantryItem(requireDb(), { ...item, updatedAt: Date.now() });
    await afterWrite();
  };

  /** Adds to the entry with the same name and unit, or creates one. Call it inside `queueEdit`. */
  const writeListAddition = async (name: string, quantity: number, unit: Unit) => {
    const db = requireDb();
    const previous = get().shopping;
    const cleanName = cleanListName(name);
    const key = normalizeName(cleanName);
    const existing = previous.find((item) => normalizeName(item.name) === key && item.unit === unit);
    const now = Date.now();
    const next = existing
      ? previous.map((item) =>
          item.id === existing.id
            ? { ...item, quantity: capQuantity(item.quantity + quantity), source: 'manual' as const, updatedAt: now }
            : item,
        )
      : [
          ...previous,
          {
            id: Crypto.randomUUID(),
            name: cleanName,
            quantity: capQuantity(quantity),
            unit,
            checked: false,
            source: 'manual' as const,
            updatedAt: now,
          },
        ];
    await replaceShopping(db, previous, next);
    set({ shopping: await listShopping(db) });
    void get().syncNow();
  };

  /** Shows what an account change left in SQLite. */
  const showAccountChange = async (busy: boolean) => {
    set({ account: { ...get().account, busy } });
    const previousState = get().account.state;
    try {
      const db = requireDb();
      if (!accountStore) return;
      const snapshot = await accountStore.read();
      const pantry = await listPantry(db);
      const shopping = await listShopping(db);
      const counts = await outboxCounts(db);
      set({ account: toAccountView(snapshot, busy), pantry, shopping, sync: { ...get().sync, ...counts } });
      if (!canSync(snapshot.state)) return;
      await reconcile(pantry);
      if (snapshot.state !== previousState) void get().syncNow();
    } catch (error) {
      console.warn('[account] could not reload the data', error);
    }
  };

  const flushAndShow = async (db: SQLiteDatabase, syncEngine: SyncEngine) => {
    set({ sync: { ...get().sync, syncing: true } });
    try {
      const last = await syncEngine.flush();
      set({ sync: { ...(await outboxCounts(db)), syncing: false, last } });
      if (last.pulled > 0) {
        // Remote changes were written to SQLite: show them, then recompute the automatic list.
        set({ pantry: await listPantry(db), shopping: await listShopping(db) });
        await reconcile(get().pantry);
      }
    } catch {
      set({ sync: { ...get().sync, ...(await outboxCounts(db)), syncing: false } });
    }
  };

  /**
   * The last chance to send changes before signing out, and what the user would lose without it.
   * Null when the run found that the session is gone: there is nothing to sign out of.
   */
  const sendBeforeSigningOut = async (accounts: AccountStore) => {
    let lowPower = false;
    // With an expired session nothing can be sent, so there is no run.
    if (get().account.state === 'linked') {
      // A run already in progress may have started before the latest change.
      await runningFlush;
      await get().syncNow({ force: true });
      if (get().account.state !== 'linked') return null;
      lowPower = get().sync.last?.skipped === 'low-power';
    }
    return { ...(await accounts.countUnsynced()), lowPower };
  };

  /** Not part of `runningFlush`: the account actions wait for that one. */
  const applyLostSession = async () => {
    const reason = lostSession;
    lostSession = null;
    if (reason) await accountService?.handleSessionLoss(reason);
  };

  /** Also outside `runningFlush`. `restore` combines the phone with the Google account. */
  const adoptSavedLogin = async () => {
    if (!hasSavedLogin) return;
    hasSavedLogin = false;
    await accountService?.restore();
  };

  return {
    db: null,
    ready: false,
    pantry: [],
    shopping: [],
    sync: { pending: 0, failed: 0, syncing: false },
    account: {
      state: 'guest',
      profile: null,
      busy: false,
      inviteDismissed: true,
      deletionFailed: false,
      isDeletionRunning: false,
    },
    isDeletingAccount: false,

    async init(db) {
      const accounts = sqliteAccountStore(db);
      accountStore = accounts;
      const snapshot = await accounts.read();
      // A Firebase failure must never block the app: it keeps working offline, without sync.
      try {
        const { auth, firestore } = initFirebase();
        const session = firebaseSession(auth, {
          getAccountState: async () => (await accounts.read()).state,
          onSessionLost: (reason) => {
            lostSession = reason;
          },
          onSavedLogin: () => {
            hasSavedLogin = true;
          },
          prepareGuestUpload: (uid) => accounts.prepareGuestUpload(uid),
        });
        engine = new SyncEngine({
          outbox: sqliteOutbox(db),
          api: new FirestoreRemote(firestore, session.syncUid),
          session,
          replica: sqliteReplica(db),
          isOnline,
          isLowPowerMode: isLowPowerModeEnabled,
        });
        const gateway = firebaseAccount(auth, firestore);
        cloudData = gateway;
        accountService = createAccountService({
          store: accounts,
          auth: gateway,
          cloud: gateway,
          identity: googleIdentity(),
          isOnline,
          waitForSyncIdle: async () => {
            await runningFlush;
          },
          onChange: showAccountChange,
        });
      } catch (error) {
        console.warn('[sync] Firebase init failed; sync disabled', error);
        engine = null;
        accountService = null;
        cloudData = null;
      }
      set({
        db,
        account: toAccountView(snapshot, false),
        pantry: await listPantry(db),
        shopping: await listShopping(db),
      });
      await reconcile(get().pantry);
      set({ ready: true, sync: { ...get().sync, ...(await outboxCounts(db)) } });
      // Not awaited: it may need the network, and the app must open without it.
      restoring = accountService?.restore() ?? Promise.resolve();
    },

    savePantry: (item) => queueEdit(() => saveAndShow(item)),

    consume: (id, amount = 1) =>
      queueEdit(async () => {
        const item = get().pantry.find((p) => p.id === id);
        if (!item) return;
        const quantity = Math.max(0, Math.round((item.quantity - amount) * 100) / 100);
        await saveAndShow({ ...item, quantity });
      }),

    removePantry: (id) =>
      queueEdit(async () => {
        await deletePantryItem(requireDb(), id);
        await afterWrite();
      }),

    adjustPantry: (id, field, delta) =>
      queueEdit(async () => {
        const item = get().pantry.find((p) => p.id === id);
        if (!item) return;
        const rounded = Math.round((item[field] + delta) * 100) / 100;
        const value = capQuantity(Math.max(0, rounded));
        if (value === item[field]) return;
        await saveAndShow({ ...item, [field]: value });
      }),

    addToList: (name, quantity, unit) => queueEdit(() => writeListAddition(name, quantity, unit)),

    addToListOnce: (name, quantity, unit) =>
      queueEdit(async () => {
        const key = normalizeName(cleanListName(name));
        const isListed = get().shopping.some((item) => normalizeName(item.name) === key);
        if (isListed) return false;
        await writeListAddition(name, quantity, unit);
        return true;
      }),

    toggleListItem: (id) =>
      queueEdit(async () => {
        const db = requireDb();
        const previous = get().shopping;
        const next = previous.map((item) =>
          item.id === id ? { ...item, checked: !item.checked, updatedAt: Date.now() } : item,
        );
        await replaceShopping(db, previous, next);
        set({ shopping: await listShopping(db) });
        void get().syncNow();
      }),

    storeChecked: () =>
      queueEdit(async () => {
        const db = requireDb();
        const checked = get().shopping.filter((item) => item.checked);
        if (checked.length === 0) return 0;
        const now = Date.now();
        for (const bought of checked) {
          const match = get().pantry.find(
            (p) => normalizeName(p.name) === normalizeName(bought.name) && p.unit === bought.unit,
          );
          const item: PantryItem = match
            ? restock(match, bought.quantity, now)
            : {
                id: Crypto.randomUUID(),
                name: bought.name,
                category: 'other',
                quantity: bought.quantity,
                minQuantity: 0,
                unit: bought.unit,
                expiresOn: null,
                updatedAt: now,
              };
          await savePantryItem(db, item);
        }
        const previous = get().shopping;
        // An item checked while these were saved is not in the pantry yet, so it stays on the list.
        const storedIds = new Set(checked.map((item) => item.id));
        await replaceShopping(db, previous, previous.filter((item) => !storedIds.has(item.id)));
        set({ shopping: await listShopping(db) });
        await afterWrite();
        return checked.length;
      }),

    async syncNow(options) {
      const db = get().db;
      if (!db || !engine) return;
      await restoring;
      const { state } = get().account;
      if (!canSync(state)) {
        if (needsResume(state)) await accountService?.resume();
        return;
      }
      if (options?.force) await retryNow(db);
      runningFlush ??= flushAndShow(db, engine).finally(() => {
        runningFlush = null;
      });
      await runningFlush;
      await applyLostSession();
      await adoptSavedLogin();
    },

    async signInWithGoogle(options) {
      await restoring;
      return accountService ? accountService.signIn(options) : ACCOUNT_UNAVAILABLE;
    },

    async signOut({ discardUnsynced = false } = {}) {
      await restoring;
      if (!accountService || !accountStore) return { status: 'failed' };
      if (!discardUnsynced) {
        const unsynced = await sendBeforeSigningOut(accountStore);
        if (!unsynced) return { status: 'failed' };
        if (unsynced.count > 0) return { status: 'unsynced', ...unsynced };
      }
      const result = await accountService.signOut();
      return { status: result.ok ? 'signed-out' : 'failed' };
    },

    async deleteAccount() {
      set({ isDeletingAccount: true });
      try {
        await restoring;
        return accountService ? await accountService.deleteAccount() : ACCOUNT_UNAVAILABLE;
      } finally {
        set({ isDeletingAccount: false });
      }
    },

    async dismissAccountInvite() {
      set({ account: { ...get().account, inviteDismissed: true } });
      await accountStore?.dismissInvite();
    },

    async retryAccount() {
      await restoring;
      await accountService?.resume();
    },

    async dismissDeletionFailure() {
      set({ account: { ...get().account, deletionFailed: false } });
      await accountStore?.dismissDeletionFailure();
    },
  };
});
