import { NAME_MAX } from '@despensa/shared';
import NetInfo from '@react-native-community/netinfo';
import * as Crypto from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';
import { create } from 'zustand';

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
import { normalizeName } from '@/domain/names';
import { capQuantity, neededFromPantry, reconcileShoppingList } from '@/domain/shopping';
import type { PantryItem, ShoppingItem, Unit } from '@/domain/types';
import { initFirebase } from '@/sync/firebase';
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

interface AppState {
  db: SQLiteDatabase | null;
  ready: boolean;
  pantry: PantryItem[];
  shopping: ShoppingItem[];
  sync: SyncState;

  init(db: SQLiteDatabase): Promise<void>;
  savePantry(item: PantryItem): Promise<void>;
  consume(id: string, amount?: number): Promise<void>;
  removePantry(id: string): Promise<void>;
  addToList(name: string, quantity: number, unit: Unit): Promise<void>;
  toggleListItem(id: string): Promise<void>;
  /** Moves checked items into the pantry and removes them from the list. */
  storeChecked(): Promise<number>;
  /** Sends pending changes, then downloads remote ones. With `force`, waiting and failed ops are sent right away. */
  syncNow(options?: { force?: boolean }): Promise<void>;
}

/** Created in `init`: it needs the open database and the Firebase session. */
let engine: SyncEngine | null = null;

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

  return {
    db: null,
    ready: false,
    pantry: [],
    shopping: [],
    sync: { pending: 0, failed: 0, syncing: false },

    async init(db) {
      // A Firebase failure must never block the app: it keeps working offline, without sync.
      try {
        const { auth, firestore } = initFirebase();
        engine = new SyncEngine({
          outbox: sqliteOutbox(db),
          api: new FirestoreRemote(firestore, () => auth.currentUser?.uid ?? null),
          session: firebaseSession(auth),
          replica: sqliteReplica(db),
          isOnline: async () => (await NetInfo.fetch()).isConnected === true,
          isLowPowerMode: isLowPowerModeEnabled,
        });
      } catch (error) {
        console.warn('[sync] Firebase init failed; sync disabled', error);
        engine = null;
      }
      set({ db, pantry: await listPantry(db), shopping: await listShopping(db) });
      await reconcile(get().pantry);
      set({ ready: true, sync: { ...get().sync, ...(await outboxCounts(db)) } });
    },

    async savePantry(item) {
      await savePantryItem(requireDb(), { ...item, updatedAt: Date.now() });
      await afterWrite();
    },

    async consume(id, amount = 1) {
      const item = get().pantry.find((p) => p.id === id);
      if (!item) return;
      const quantity = Math.max(0, Math.round((item.quantity - amount) * 100) / 100);
      await get().savePantry({ ...item, quantity });
    },

    async removePantry(id) {
      await deletePantryItem(requireDb(), id);
      await afterWrite();
    },

    async addToList(name, quantity, unit) {
      const db = requireDb();
      const previous = get().shopping;
      const cleanName = name.trim().slice(0, NAME_MAX);
      const key = normalizeName(cleanName);
      const existing = previous.find((item) => normalizeName(item.name) === key && item.unit === unit);
      const now = Date.now();
      const next = existing
        ? previous.map((item) =>
            item.id === existing.id
              ? {
                  ...item,
                  quantity: capQuantity(item.quantity + quantity),
                  source: 'manual' as const,
                  updatedAt: now,
                }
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
    },

    async toggleListItem(id) {
      const db = requireDb();
      const previous = get().shopping;
      const next = previous.map((item) =>
        item.id === id ? { ...item, checked: !item.checked, updatedAt: Date.now() } : item,
      );
      await replaceShopping(db, previous, next);
      set({ shopping: await listShopping(db) });
      void get().syncNow();
    },

    async storeChecked() {
      const db = requireDb();
      const checked = get().shopping.filter((item) => item.checked);
      if (checked.length === 0) return 0;
      const now = Date.now();
      for (const bought of checked) {
        const match = get().pantry.find(
          (p) => normalizeName(p.name) === normalizeName(bought.name) && p.unit === bought.unit,
        );
        const item: PantryItem = match
          ? { ...match, quantity: capQuantity(match.quantity + bought.quantity), updatedAt: now }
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
      await replaceShopping(db, previous, previous.filter((item) => !item.checked));
      set({ shopping: await listShopping(db) });
      await afterWrite();
      return checked.length;
    },

    async syncNow(options) {
      const db = get().db;
      if (!db || !engine) return;
      if (options?.force) await retryNow(db);
      set({ sync: { ...get().sync, syncing: true } });
      try {
        const last = await engine.flush();
        set({ sync: { ...(await outboxCounts(db)), syncing: false, last } });
        if (last.pulled > 0) {
          // Remote changes were written to SQLite: show them, then recompute the automatic list.
          set({ pantry: await listPantry(db), shopping: await listShopping(db) });
          await reconcile(get().pantry);
        }
      } catch {
        set({ sync: { ...get().sync, ...(await outboxCounts(db)), syncing: false } });
      }
    },
  };
});
