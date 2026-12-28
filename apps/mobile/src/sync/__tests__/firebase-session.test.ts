import type { AccountState } from '@/account/account-state';

import { firebaseSession } from '../firebase-session';
import { FirestoreRemote } from '../firestore-remote';
import { MemoryOutbox } from '../memory-outbox';
import { MemoryReplica } from '../memory-replica';
import { SyncEngine } from '../sync-engine';
import type { OutboxOp } from '../types';

jest.mock('@react-native-firebase/auth', () => ({
  getIdToken: async () => 'token',
  onAuthStateChanged: (_auth: unknown, listener: () => void) => {
    void Promise.resolve().then(listener);
    return () => {};
  },
  reload: async () => {},
}));

/** The documents written, by path. `mockAfterWrite` stands for what happens in the meantime. */
const mockWrittenPaths: string[] = [];
let mockAfterWrite = () => {};
jest.mock('@react-native-firebase/firestore', () => ({
  doc: (_firestore: unknown, ...segments: string[]) => segments.join('/'),
  runTransaction: async (_firestore: unknown, update: (transaction: unknown) => Promise<unknown>) =>
    update({
      get: async () => ({ exists: () => false }),
      set: (path: string) => {
        mockWrittenPaths.push(path);
        mockAfterWrite();
      },
    }),
  serverTimestamp: () => 'server-time',
  Timestamp: { fromMillis: (ms: number) => ms },
  collection: () => null,
  query: () => null,
  where: () => null,
  orderBy: () => null,
  limit: () => null,
  getDocsFromServer: async () => ({ docs: [] }),
}));

function queuedDelete(entityId: string, createdAt: number): OutboxOp {
  return {
    id: `op-${entityId}`,
    entity: 'pantry',
    entityId,
    kind: 'delete',
    payload: null,
    attempts: 0,
    nextAttemptAt: 0,
    status: 'pending',
    lastError: null,
    createdAt,
  };
}

const nativeAuth = (auth: unknown) => auth as Parameters<typeof firebaseSession>[0];

/** A guest with two queued changes, syncing through the real session and remote. */
function guestSync() {
  const auth = { currentUser: { uid: 'uid-anonymous', isAnonymous: true } };
  const onSavedLogin = jest.fn();
  const prepareGuestUpload = jest.fn<Promise<void>, [string]>(async () => {});
  const session = firebaseSession(nativeAuth(auth), {
    getAccountState: async () => 'guest',
    onSessionLost: jest.fn(),
    onSavedLogin,
    prepareGuestUpload,
  });
  const outbox = new MemoryOutbox();
  outbox.add(queuedDelete('milk', 1));
  outbox.add(queuedDelete('eggs', 2));
  const engine = new SyncEngine({
    outbox,
    api: new FirestoreRemote({} as ConstructorParameters<typeof FirestoreRemote>[0], session.syncUid),
    session,
    replica: new MemoryReplica(outbox),
    isOnline: async () => true,
    isLowPowerMode: () => false,
  });
  return { auth, session, outbox, engine, onSavedLogin, prepareGuestUpload };
}

beforeEach(() => {
  mockWrittenPaths.length = 0;
  mockAfterWrite = () => {};
});

describe('a sign-in that lands during a guest run', () => {
  it('writes nothing to the Google account and keeps the rest queued', async () => {
    const { auth, outbox, engine, onSavedLogin } = guestSync();
    mockAfterWrite = () => {
      auth.currentUser = { uid: 'uid-google', isAnonymous: false };
    };

    const result = await engine.flush();

    expect(mockWrittenPaths).toEqual(['users/uid-anonymous/pantry/milk']);
    expect(outbox.ops.map((op) => op.entityId)).toEqual(['eggs']);
    expect(result).toMatchObject({ pushed: 1, skipped: 'signed-out' });
    expect(onSavedLogin).toHaveBeenCalled();
  });

  it('does not interrupt the run when the login was linked to the same user', async () => {
    const { auth, session, engine, onSavedLogin } = guestSync();
    mockAfterWrite = () => {
      auth.currentUser = { uid: 'uid-anonymous', isAnonymous: false };
    };

    const result = await engine.flush();

    expect(session.syncUid()).toBe('uid-anonymous');
    expect(mockWrittenPaths).toEqual(['users/uid-anonymous/pantry/milk', 'users/uid-anonymous/pantry/eggs']);
    expect(result).toMatchObject({ pushed: 2 });
    expect(onSavedLogin).not.toHaveBeenCalled();
  });
});

describe('the upload of a guest', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  function sessionFor(state: AccountState, isAnonymous: boolean) {
    const prepareGuestUpload = jest.fn<Promise<void>, [string]>(async () => {});
    const session = firebaseSession(nativeAuth({ currentUser: { uid: 'uid-ana', isAnonymous } }), {
      getAccountState: async () => state,
      onSessionLost: jest.fn(),
      onSavedLogin: jest.fn(),
      prepareGuestUpload,
    });
    return { session, prepareGuestUpload };
  }

  it('prepares the upload only for an anonymous guest', async () => {
    const anonymousGuest = sessionFor('guest', true);
    let hasPrepared = false;
    anonymousGuest.prepareGuestUpload.mockImplementation(async () => {
      await Promise.resolve();
      hasPrepared = true;
    });

    expect(await anonymousGuest.session.getToken()).toBe('token');
    expect(hasPrepared).toBe(true);
    expect(anonymousGuest.prepareGuestUpload).toHaveBeenCalledWith('uid-ana');

    const googleGuest = sessionFor('guest', false);
    expect(await googleGuest.session.getToken()).toBeNull();
    expect(googleGuest.prepareGuestUpload).not.toHaveBeenCalled();

    const linked = sessionFor('linked', false);
    expect(await linked.session.getToken()).toBe('token');
    expect(linked.prepareGuestUpload).not.toHaveBeenCalled();
  });

  it('is not prepared by a token refresh, which happens in the middle of a run', async () => {
    const { session, prepareGuestUpload } = sessionFor('guest', true);

    expect(await session.refresh()).toBe('token');

    expect(prepareGuestUpload).not.toHaveBeenCalled();
  });

  it('sends the rows it queued in the same run', async () => {
    const { outbox, engine, prepareGuestUpload } = guestSync();
    prepareGuestUpload.mockImplementation(async () => {
      outbox.add(queuedDelete('rice', 3));
    });

    const result = await engine.flush();

    expect(mockWrittenPaths).toEqual([
      'users/uid-anonymous/pantry/milk',
      'users/uid-anonymous/pantry/eggs',
      'users/uid-anonymous/pantry/rice',
    ]);
    expect(result).toMatchObject({ pushed: 3 });
  });

  it('sends nothing when the rows cannot be queued', async () => {
    const { session, outbox, engine, prepareGuestUpload } = guestSync();
    prepareGuestUpload.mockRejectedValue(new Error('disk full'));
    jest.spyOn(console, 'warn').mockImplementation(() => {});

    const result = await engine.flush();

    expect(result).toMatchObject({ pushed: 0, skipped: 'signed-out' });
    expect(session.syncUid()).toBeNull();
    expect(mockWrittenPaths).toEqual([]);
    expect(outbox.ops).toHaveLength(2);
  });
});
