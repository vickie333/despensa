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

/** A guest with two queued changes, syncing through the real session and remote. */
function guestSync() {
  const auth = { currentUser: { uid: 'uid-anonymous', isAnonymous: true } };
  const onSavedLogin = jest.fn();
  const session = firebaseSession(auth as unknown as Parameters<typeof firebaseSession>[0], {
    getAccountState: async () => 'guest',
    onSessionLost: jest.fn(),
    onSavedLogin,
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
  return { auth, session, outbox, engine, onSavedLogin };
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
