import type { SQLiteDatabase } from 'expo-sqlite';

import type { AccountState } from '@/account/account-state';
import type { UnsyncedData } from '@/account/account-types';
import { useAppStore } from '@/state/store';
import type { FlushResult } from '@/sync/sync-engine';

/** What the store's sign-out decides. Everything around it is replaced. */
let mockState: AccountState = 'linked';
let mockHasRunningDelete = false;
const mockFlush = jest.fn<Promise<FlushResult>, []>();
const mockCountUnsynced = jest.fn<Promise<UnsyncedData>, []>();
const mockSignOut = jest.fn(async () => ({ ok: true }));

jest.mock('@/data/database', () => ({
  listPantry: async () => [],
  listShopping: async () => [],
  outboxCounts: async () => ({ pending: 0, failed: 0 }),
  replaceShopping: async () => {},
  retryNow: async () => {},
  sqliteOutbox: () => ({}),
  sqliteReplica: () => ({}),
}));
jest.mock('@/data/account-store', () => ({
  sqliteAccountStore: () => ({
    read: async () => ({ state: mockState, profile: null, inviteDismissed: true, deletionFailed: false }),
    countUnsynced: () => mockCountUnsynced(),
  }),
}));
jest.mock('@/account/account-service', () => ({
  createAccountService: () => ({ restore: async () => ({ ok: true }), signOut: () => mockSignOut() }),
}));
jest.mock('@/account/google-identity', () => ({ googleIdentity: () => ({}) }));
jest.mock('@/sync/firebase', () => ({ initFirebase: () => ({ auth: {}, firestore: {} }) }));
jest.mock('@/sync/firebase-account', () => ({
  firebaseAccount: () => ({ hasRunningDelete: () => mockHasRunningDelete }),
}));
jest.mock('@/sync/firebase-session', () => ({ firebaseSession: () => ({ syncUid: () => null }) }));
jest.mock('@/sync/firestore-remote', () => ({ FirestoreRemote: class {} }));
jest.mock('@/sync/sync-engine', () => ({
  SyncEngine: class {
    flush = () => mockFlush();
  },
}));
jest.mock('@modules/power-mode', () => ({ isLowPowerModeEnabled: () => false }));

function flushResult(skipped?: FlushResult['skipped']): FlushResult {
  return { pushed: 0, pulled: 0, retrying: 0, failed: 0, skipped };
}

async function signOutFrom(state: AccountState, options?: { discardUnsynced: boolean }) {
  mockState = state;
  await useAppStore.getState().init({} as SQLiteDatabase);
  return useAppStore.getState().signOut(options);
}

beforeEach(() => {
  jest.clearAllMocks();
  mockFlush.mockResolvedValue(flushResult());
  mockCountUnsynced.mockResolvedValue({ count: 0, onlyCopy: false });
});

describe('signing out', () => {
  it('signs out once everything was sent', async () => {
    expect(await signOutFrom('linked')).toEqual({ status: 'signed-out' });

    expect(mockFlush).toHaveBeenCalledTimes(1);
    expect(mockSignOut).toHaveBeenCalledTimes(1);
  });

  it.each<[FlushResult['skipped'], boolean]>([
    ['low-power', true],
    ['offline', false],
  ])('stops when the run was skipped as %s', async (skipped, lowPower) => {
    mockFlush.mockResolvedValue(flushResult(skipped));
    mockCountUnsynced.mockResolvedValue({ count: 2, onlyCopy: false });

    expect(await signOutFrom('linked')).toEqual({ status: 'unsynced', count: 2, onlyCopy: false, lowPower });

    expect(mockSignOut).not.toHaveBeenCalled();
  });

  it('sends nothing after the session ended, and still counts what would be lost', async () => {
    mockCountUnsynced.mockResolvedValue({ count: 4, onlyCopy: true });

    expect(await signOutFrom('expired')).toEqual({ status: 'unsynced', count: 4, onlyCopy: true, lowPower: false });

    expect(mockFlush).not.toHaveBeenCalled();
    expect(mockSignOut).not.toHaveBeenCalled();
  });

  it('counts nothing once the user accepted the loss', async () => {
    expect(await signOutFrom('expired', { discardUnsynced: true })).toEqual({ status: 'signed-out' });

    expect(mockCountUnsynced).not.toHaveBeenCalled();
    expect(mockSignOut).toHaveBeenCalledTimes(1);
  });
});

describe('a deletion past its deadline', () => {
  afterEach(() => {
    mockHasRunningDelete = false;
  });

  it.each<[AccountState, boolean, boolean]>([
    ['deleting', true, true],
    ['deleting', false, false],
    // Signing in also deletes docs, those of the anonymous account.
    ['connecting', true, false],
  ])('in %s with a running delete: %s, shows it as running: %s', async (state, hasRunningDelete, shown) => {
    mockState = state;
    mockHasRunningDelete = hasRunningDelete;

    await useAppStore.getState().init({} as SQLiteDatabase);

    expect(useAppStore.getState().account.isDeletionRunning).toBe(shown);
  });
});
