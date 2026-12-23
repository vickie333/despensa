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
} from '@/data/database';
import { normalizeName } from '@/domain/names';
import { neededFromPantry, reconcileShoppingList } from '@/domain/shopping';
import type { PantryItem, ShoppingItem, Unit } from '@/domain/types';
import { FakeRemote } from '@/sync/fake-remote';
import { isAccessTokenValid, secureSession } from '@/sync/session';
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
  /** Sends pending changes. With `force`, waiting and failed ops are sent right away. */
  syncNow(options?: { force?: boolean }): Promise<void>;
}

/**
 * The backend is simulated. 20% of requests fail like a bad mobile connection,
 * so retries and backoff can be seen working in the app.
 */
const remote = new FakeRemote({
  failureRate: 0.2,
  latencyMs: 300,
  validToken: (token) => isAccessTokenValid(token),
});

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
    const next = reconcileShoppingList(previous, neededFromPantry(pantry), Crypto.randomUUID, Date.now());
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
      engine = new SyncEngine({
        outbox: sqliteOutbox(db),
        api: remote,
        session: secureSession,
        isOnline: async () => (await NetInfo.fetch()).isConnected === true,
        isLowPowerMode: isLowPowerModeEnabled,
      });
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
      const key = normalizeName(name);
      const existing = previous.find((item) => normalizeName(item.name) === key && item.unit === unit);
      const now = Date.now();
      const next = existing
        ? previous.map((item) =>
            item.id === existing.id
              ? { ...item, quantity: item.quantity + quantity, source: 'manual' as const, updatedAt: now }
              : item,
          )
        : [
            ...previous,
            { id: Crypto.randomUUID(), name: name.trim(), quantity, unit, checked: false, source: 'manual' as const, updatedAt: now },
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
          ? { ...match, quantity: match.quantity + bought.quantity, updatedAt: now }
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
      } catch {
        set({ sync: { ...get().sync, ...(await outboxCounts(db)), syncing: false } });
      }
    },
  };
});
