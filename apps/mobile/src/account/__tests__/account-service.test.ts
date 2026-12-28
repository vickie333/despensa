import { createAccountService } from '@/account/account-service';
import { type AccountState, assertAccountTransition, canSync } from '@/account/account-state';
import {
  type AccountEmails,
  type AccountProfile,
  type AccountSnapshot,
  type AccountStore,
  type AuthGateway,
  type AuthUser,
  type CloudData,
  type GoogleIdentity,
  GoogleNotConfiguredError,
  type GoogleSignInResult,
  RequestTimeoutError,
} from '@/account/account-types';
import { planMerge } from '@/account/merge-plan';
import type { PantryItem } from '@/domain/types';
import { firebaseSession } from '@/sync/firebase-session';
import { MemoryOutbox } from '@/sync/memory-outbox';
import { MemoryReplica } from '@/sync/memory-replica';
import { SyncEngine } from '@/sync/sync-engine';
import type { RemoteApi, RemoteDoc } from '@/sync/types';

/** The real `firebaseSession` runs against these, so G4 is tested where it is enforced. */
const mockSignInAnonymously = jest.fn(async () => ({ user: { uid: 'new-anonymous', isAnonymous: true } }));
const mockReload = jest.fn(async () => {});
jest.mock('@react-native-firebase/auth', () => ({
  getIdToken: async () => 'token',
  onAuthStateChanged: (_auth: unknown, listener: () => void) => {
    void Promise.resolve().then(listener);
    return () => {};
  },
  reload: () => mockReload(),
  signInAnonymously: () => mockSignInAnonymously(),
}));

const ANA: AccountProfile = { googleId: 'google-ana', name: 'Ana Torres', email: 'ana.torres@example.com' };
const BEA: AccountProfile = { googleId: 'google-bea', name: 'Bea Ruiz', email: 'bea.ruiz@example.com' };

function milk(id: string, updatedAt = 10): PantryItem {
  return {
    id,
    name: 'Milk',
    category: 'dairy',
    quantity: 1,
    minQuantity: 0,
    unit: 'L',
    expiresOn: null,
    updatedAt,
  };
}

const remoteDoc = (item: PantryItem): RemoteDoc => ({
  entity: 'pantry',
  id: item.id,
  item,
  updatedAt: item.updatedAt,
  lastOpId: 'op',
  serverUpdatedAtMs: item.updatedAt,
});

/** A different product from the phone's milk, so combining keeps both. */
const remoteEggs = remoteDoc({ ...milk('remote', 20), name: 'Eggs' });

const anonymousUser: AuthUser = { uid: 'anonymous', isAnonymous: true, googleProfile: null };
const googleUser = (uid = 'uid-ana'): AuthUser => ({ uid, isAnonymous: false, googleProfile: ANA });

const authError = (code: string) => Object.assign(new Error(code), { code: `auth/${code}` });

interface Scenario {
  state?: AccountState;
  uid?: string | null;
  profile?: AccountProfile | null;
  anonymousDocsDeleted?: boolean;
  user?: AuthUser | null;
  /** The uid of a Despensa account that already belongs to Ana's Google account. */
  existingUid?: string;
  localItems?: PantryItem[];
  remoteDocs?: RemoteDoc[];
}

/** An in-memory phone, following the same statechart as the SQLite store. */
function memoryStore(scenario: Scenario) {
  const phone = {
    snapshot: {
      state: scenario.state ?? 'guest',
      uid: scenario.uid ?? null,
      profile: scenario.profile ?? null,
      mergingProfile: null,
      anonymousDocsDeleted: scenario.anonymousDocsDeleted ?? false,
      deletionFailed: false,
      inviteDismissed: false,
    } as AccountSnapshot,
    pantry: scenario.localItems ?? [milk('local')],
    requeued: false,
    states: [] as AccountState[],
  };

  const moveTo = (to: AccountState, changes: Partial<AccountSnapshot> = {}) => {
    const from = phone.snapshot.state;
    if (from === to) return;
    assertAccountTransition(from, to);
    patch({ ...changes, state: to });
    phone.states.push(to);
  };
  const patch = (changes: Partial<AccountSnapshot>) => {
    phone.snapshot = { ...phone.snapshot, ...changes };
  };
  const clear = () => {
    phone.pantry = [];
    patch({ uid: null, profile: null, mergingProfile: null, anonymousDocsDeleted: false, deletionFailed: false });
  };
  const owner = (profile: AccountProfile, uid: string) => ({
    uid,
    profile,
    mergingProfile: null,
    anonymousDocsDeleted: false,
  });

  const store: AccountStore = {
    read: async () => phone.snapshot,
    beginConnecting: async () => moveTo('connecting'),
    beginMerging: async (profile) => moveTo('merging', { mergingProfile: profile }),
    beginLeaving: async () => moveTo('leaving'),
    beginDeleting: async () => moveTo('deleting', { deletionFailed: false }),
    markExpired: async () => moveTo('expired'),
    markAnonymousDocsDeleted: async () => patch({ anonymousDocsDeleted: true }),
    prepareGuestUpload: async () => {},
    finishFirstLink: async (profile, uid) => {
      phone.requeued = true;
      moveTo('linked', owner(profile, uid));
    },
    finishLink: async (profile, uid) => moveTo('linked', owner(profile, uid)),
    cancelConnecting: async () => {
      if (phone.snapshot.anonymousDocsDeleted) phone.requeued = true;
      moveTo(phone.snapshot.uid ? 'expired' : 'guest', { anonymousDocsDeleted: false });
    },
    finishMerge: async (remoteDocs, profile, uid) => {
      const plan = planMerge({
        localPantry: phone.pantry,
        localShopping: [],
        locallyDeletedIds: [],
        remoteDocs,
      });
      const removedIds = plan.removeLocal.map(({ id }) => id);
      const kept = phone.pantry.filter((item) => !removedIds.includes(item.id));
      phone.pantry = [...kept, ...plan.addLocal.map((doc) => doc.item as PantryItem)];
      moveTo('linked', { ...owner(profile, uid), deletionFailed: false });
    },
    failDeleting: async () => {
      phone.requeued = true;
      moveTo('linked', { deletionFailed: true });
    },
    clearAndBecomeGuest: async () => {
      clear();
      moveTo('guest');
    },
    clearAndFinishLink: async (profile, uid) => {
      clear();
      moveTo('linked', owner(profile, uid));
    },
    dismissInvite: async () => {},
    dismissDeletionFailure: async () => patch({ deletionFailed: false }),
    countUnsynced: async () => ({ count: phone.pantry.length, onlyCopy: false }),
  };
  return { phone, store };
}

function setup(scenario: Scenario = {}) {
  const { phone, store } = memoryStore(scenario);
  const firebase = { user: scenario.user === undefined ? anonymousUser : scenario.user };

  const auth = {
    currentUser: jest.fn(async () => firebase.user),
    link: jest.fn<Promise<'linked' | 'already-in-use'>, [string]>(async () => {
      if (scenario.existingUid) return 'already-in-use';
      firebase.user = googleUser(firebase.user?.uid);
      return 'linked';
    }),
    signIn: jest.fn(async () => {
      firebase.user = googleUser(scenario.existingUid ?? 'uid-ana');
    }),
    reauthenticate: jest.fn(async () => {}),
    deleteUser: jest.fn(async () => {
      firebase.user = null;
    }),
    checkSession: jest.fn(async () => {}),
    signOut: jest.fn(async () => {
      firebase.user = null;
    }),
  } satisfies AuthGateway;

  const cloud = {
    pullAll: jest.fn(async () => scenario.remoteDocs ?? []),
    deleteAllDocs: jest.fn(async () => {}),
    hasRunningDelete: () => false,
  } satisfies CloudData;

  const identity = {
    signIn: jest.fn<Promise<GoogleSignInResult>, []>(async () => ({
      status: 'success',
      idToken: 'id-token',
      profile: ANA,
    })),
    signOut: jest.fn(async () => {}),
  } satisfies GoogleIdentity;

  const network = { online: true };
  const waitForSyncIdle = jest.fn(async () => {});
  const service = createAccountService({
    store,
    auth,
    cloud,
    identity,
    isOnline: async () => network.online,
    waitForSyncIdle,
    onChange: async () => {},
  });
  const confirmCombine = jest.fn<Promise<boolean>, [AccountEmails]>(async () => true);
  const signIn = () => service.signIn({ confirmCombine });
  return { service, signIn, confirmCombine, phone, firebase, auth, cloud, identity, network, waitForSyncIdle };
}

const linked: Scenario = { state: 'linked', uid: 'uid-ana', profile: ANA, user: googleUser() };
const expired: Scenario = { state: 'expired', uid: 'uid-ana', profile: ANA, user: null };
const itemIds = (items: PantryItem[]) => items.map((item) => item.id);

beforeEach(() => {
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  jest.restoreAllMocks();
  mockSignInAnonymously.mockClear();
  mockReload.mockReset();
});

describe('signing in', () => {
  it('links the anonymous account, keeps the items and queues them all again', async () => {
    const { signIn, phone, cloud, waitForSyncIdle } = setup();

    expect(await signIn()).toEqual({ ok: true });

    expect(phone.snapshot).toMatchObject({ state: 'linked', uid: 'anonymous', profile: ANA });
    expect(itemIds(phone.pantry)).toEqual(['local']);
    expect(phone.requeued).toBe(true);
    expect(cloud.deleteAllDocs).not.toHaveBeenCalled();
    expect(waitForSyncIdle).toHaveBeenCalled();
  });

  it('combines with the pantry the Google account already has', async () => {
    const { signIn, phone, cloud } = setup({
      existingUid: 'uid-ana',
      remoteDocs: [remoteDoc(milk('remote', 20))],
    });

    expect(await signIn()).toEqual({ ok: true });

    expect(cloud.deleteAllDocs).toHaveBeenCalledTimes(1);
    expect(phone.states).toEqual(['connecting', 'merging', 'linked']);
    expect(itemIds(phone.pantry)).toEqual(['remote']);
  });

  it('goes back to guest when the user cancels', async () => {
    const { signIn, phone, identity } = setup();
    identity.signIn.mockResolvedValue({ status: 'cancelled' });

    expect(await signIn()).toEqual({ ok: false, reason: 'cancelled' });
    expect(phone.snapshot.state).toBe('guest');
  });

  it('goes back to expired when the user cancels after a lost session', async () => {
    const { signIn, phone, identity } = setup(expired);
    identity.signIn.mockResolvedValue({ status: 'cancelled' });

    await signIn();

    expect(phone.snapshot.state).toBe('expired');
  });

  it('keeps the data when the same account signs in again', async () => {
    const { signIn, phone, auth } = setup({ ...expired, existingUid: 'uid-ana' });

    expect(await signIn()).toEqual({ ok: true });

    expect(auth.link).not.toHaveBeenCalled();
    expect(phone.states).toEqual(['connecting', 'linked']);
    expect(itemIds(phone.pantry)).toEqual(['local']);
    expect(phone.requeued).toBe(false);
  });

  it('clears the phone when the account was deleted and created again', async () => {
    const { signIn, phone } = setup({ ...expired, existingUid: 'uid-new' });

    await signIn();

    expect(phone.snapshot).toMatchObject({ state: 'linked', uid: 'uid-new' });
    expect(phone.pantry).toEqual([]);
  });

  it('queues everything again when it fails after the anonymous docs were deleted', async () => {
    const { signIn, phone, auth } = setup({ existingUid: 'uid-ana' });
    auth.signIn.mockRejectedValue(authError('network-request-failed'));

    expect(await signIn()).toEqual({ ok: false, reason: 'failed' });

    expect(phone.snapshot.state).toBe('guest');
    expect(phone.requeued).toBe(true);
  });

  it('leaves the Google account before going back to guest', async () => {
    const { signIn, phone, auth, firebase } = setup({ existingUid: 'uid-ana' });
    auth.signIn.mockImplementation(async () => {
      firebase.user = googleUser('uid-ana');
      throw new Error('timeout');
    });

    await signIn();

    expect(auth.signOut).toHaveBeenCalled();
    expect(phone.snapshot.state).toBe('guest');
  });

  it('stays combining while offline and finishes later', async () => {
    const { service, signIn, phone, cloud } = setup({ existingUid: 'uid-ana', remoteDocs: [remoteDoc(milk('remote', 20))] });
    cloud.pullAll.mockRejectedValueOnce(new Error('offline'));

    expect(await signIn()).toEqual({ ok: false, reason: 'failed' });
    expect(phone.snapshot).toMatchObject({ state: 'merging', uid: null });
    expect(itemIds(phone.pantry)).toEqual(['local']);

    expect(await service.resume()).toEqual({ ok: true });
    expect(phone.snapshot).toMatchObject({ state: 'linked', uid: 'uid-ana' });
  });

  it('expires when the session is lost while combining', async () => {
    const { signIn, phone, auth } = setup({ existingUid: 'uid-ana' });
    auth.checkSession.mockRejectedValue(authError('user-token-expired'));

    await signIn();

    expect(phone.snapshot).toMatchObject({ state: 'expired', uid: null });
    expect(itemIds(phone.pantry)).toEqual(['local']);
  });

  it('keeps the items when combining with another account fails and the session is then lost', async () => {
    const { service, signIn, phone, auth, cloud, identity, firebase } = setup({
      ...expired,
      existingUid: 'uid-bea',
      remoteDocs: [remoteEggs],
    });
    identity.signIn.mockResolvedValue({ status: 'success', idToken: 'id-token', profile: BEA });
    cloud.pullAll.mockRejectedValueOnce(new Error('offline'));

    await signIn();
    firebase.user = null;
    auth.checkSession.mockRejectedValueOnce(authError('user-token-expired'));
    await service.resume();
    expect(phone.snapshot).toMatchObject({ state: 'expired', uid: 'uid-ana', profile: ANA });

    expect(await signIn()).toEqual({ ok: true });

    expect(phone.snapshot).toMatchObject({ state: 'linked', uid: 'uid-bea', profile: BEA, mergingProfile: null });
    expect(itemIds(phone.pantry)).toEqual(['local', 'remote']);
  });

  it('combines a sign-in that ended after its deadline', async () => {
    const { service, signIn, phone, auth, firebase } = setup({ existingUid: 'uid-ana', remoteDocs: [remoteEggs] });
    auth.signIn.mockRejectedValue(new RequestTimeoutError());

    expect(await signIn()).toEqual({ ok: false, reason: 'failed' });
    expect(phone.snapshot.state).toBe('guest');
    firebase.user = googleUser('uid-ana');

    expect(await service.restore()).toEqual({ ok: true });

    expect(phone.states).toEqual(['connecting', 'guest', 'connecting', 'merging', 'linked']);
    expect(itemIds(phone.pantry)).toEqual(['local', 'remote']);
  });

  it('refuses to start offline', async () => {
    const { signIn, phone, identity, network } = setup();
    network.online = false;

    expect(await signIn()).toEqual({ ok: false, reason: 'offline' });
    expect(identity.signIn).not.toHaveBeenCalled();
    expect(phone.states).toEqual([]);
  });

  it('says when Google sign-in is not set up', async () => {
    const { signIn, phone, identity } = setup();
    identity.signIn.mockRejectedValue(new GoogleNotConfiguredError());

    expect(await signIn()).toEqual({ ok: false, reason: 'not-configured' });
    expect(phone.snapshot.state).toBe('guest');
  });

  it('runs once on a double tap', async () => {
    const { signIn, identity } = setup();

    const first = signIn();
    const second = signIn();

    expect(second).toBe(first);
    await first;
    expect(identity.signIn).toHaveBeenCalledTimes(1);
  });
});

describe('signing in with a different account than the one the phone belongs to', () => {
  const asBea = () => {
    const phone = setup({ ...expired, existingUid: 'uid-bea', remoteDocs: [remoteEggs] });
    phone.identity.signIn.mockResolvedValue({ status: 'success', idToken: 'id-token', profile: BEA });
    return phone;
  };

  it('asks with both emails before any Firebase call', async () => {
    const { signIn, confirmCombine, auth } = asBea();
    const signInsBeforeTheAnswer: number[] = [];
    confirmCombine.mockImplementation(async () => {
      signInsBeforeTheAnswer.push(auth.signIn.mock.calls.length + auth.link.mock.calls.length);
      return true;
    });

    await signIn();

    expect(confirmCombine).toHaveBeenCalledWith({ previous: ANA.email, next: BEA.email });
    expect(signInsBeforeTheAnswer).toEqual([0]);
  });

  it('changes nothing when the user declines', async () => {
    const { signIn, confirmCombine, phone, auth, cloud } = asBea();
    confirmCombine.mockResolvedValue(false);

    expect(await signIn()).toEqual({ ok: false, reason: 'cancelled' });

    expect(auth.link).not.toHaveBeenCalled();
    expect(auth.signIn).not.toHaveBeenCalled();
    expect(auth.signOut).not.toHaveBeenCalled();
    expect(cloud.pullAll).not.toHaveBeenCalled();
    expect(cloud.deleteAllDocs).not.toHaveBeenCalled();
    expect(phone.states).toEqual(['connecting', 'expired']);
    expect(phone.snapshot).toMatchObject({ uid: 'uid-ana', profile: ANA });
    expect(itemIds(phone.pantry)).toEqual(['local']);
  });

  it('combines when the user accepts', async () => {
    const { signIn, phone } = asBea();

    expect(await signIn()).toEqual({ ok: true });

    expect(phone.snapshot).toMatchObject({ state: 'linked', uid: 'uid-bea', profile: BEA });
    expect(itemIds(phone.pantry)).toEqual(['local', 'remote']);
  });

  it.each<[string, Scenario]>([
    ['the same account', { ...expired, existingUid: 'uid-ana' }],
    ['a new guest', {}],
    ['a guest joining an account', { existingUid: 'uid-ana' }],
  ])('never asks %s', async (_name, scenario) => {
    const { signIn, confirmCombine } = setup(scenario);

    expect(await signIn()).toEqual({ ok: true });

    expect(confirmCombine).not.toHaveBeenCalled();
  });
});

describe('leaving the account', () => {
  it('clears the phone on sign out', async () => {
    const { service, phone, auth, identity } = setup(linked);

    expect(await service.signOut()).toEqual({ ok: true });

    expect(phone.states).toEqual(['leaving', 'guest']);
    expect(phone.pantry).toEqual([]);
    expect(auth.signOut).toHaveBeenCalled();
    expect(identity.signOut).toHaveBeenCalled();
  });

  it('signs out after the session ended', async () => {
    const { service, phone, auth, identity } = setup(expired);

    expect(await service.signOut()).toEqual({ ok: true });

    expect(phone.states).toEqual(['leaving', 'guest']);
    expect(phone.snapshot).toMatchObject({ uid: null, profile: null });
    expect(phone.pantry).toEqual([]);
    expect(auth.signOut).toHaveBeenCalled();
    expect(identity.signOut).toHaveBeenCalled();
  });

  it('has nothing to sign out of as a guest', async () => {
    const { service, phone } = setup();

    expect(await service.signOut()).toEqual({ ok: false, reason: 'failed' });

    expect(phone.states).toEqual([]);
    expect(itemIds(phone.pantry)).toEqual(['local']);
  });

  it('still clears the phone when the Google sign-out fails', async () => {
    const { service, phone, identity } = setup(linked);
    identity.signOut.mockRejectedValue(new Error('play services'));

    await service.signOut();

    expect(phone.snapshot.state).toBe('guest');
  });

  it('deletes the cloud data, the user and the local data', async () => {
    const { service, phone, auth, cloud } = setup(linked);

    expect(await service.deleteAccount()).toEqual({ ok: true });

    expect(auth.reauthenticate).toHaveBeenCalledWith('id-token');
    expect(cloud.deleteAllDocs).toHaveBeenCalled();
    expect(auth.deleteUser).toHaveBeenCalled();
    expect(phone.states).toEqual(['deleting', 'guest']);
    expect(phone.pantry).toEqual([]);
  });

  it('keeps the local data when the deletion fails', async () => {
    const { service, phone, cloud } = setup(linked);
    cloud.deleteAllDocs.mockRejectedValue(new Error('timeout'));

    expect(await service.deleteAccount()).toEqual({ ok: false, reason: 'failed' });

    expect(phone.snapshot.state).toBe('linked');
    expect(phone.requeued).toBe(true);
    expect(itemIds(phone.pantry)).toEqual(['local']);
  });

  it('deletes nothing when the user confirms with another account', async () => {
    const { service, phone, auth, cloud } = setup(linked);
    auth.reauthenticate.mockRejectedValue(authError('user-mismatch'));

    expect(await service.deleteAccount()).toEqual({ ok: false, reason: 'user-mismatch' });

    expect(cloud.deleteAllDocs).not.toHaveBeenCalled();
    expect(phone.states).toEqual([]);
  });

  it('keeps the data and pauses when the session expires', async () => {
    const { service, phone } = setup(linked);

    await service.handleSessionLoss('expired');

    expect(phone.snapshot.state).toBe('expired');
    expect(itemIds(phone.pantry)).toEqual(['local']);
  });
});

describe('a deletion that does not finish', () => {
  it('stays deleting after a timeout, and clears once the user is gone', async () => {
    const { service, phone, auth, firebase } = setup(linked);
    auth.deleteUser.mockRejectedValue(new RequestTimeoutError());

    expect(await service.deleteAccount()).toEqual({ ok: false, reason: 'failed' });

    expect(phone.snapshot.state).toBe('deleting');
    expect(phone.requeued).toBe(false);
    expect(auth.checkSession).not.toHaveBeenCalled();

    firebase.user = null;
    await service.resume();

    expect(phone.snapshot.state).toBe('guest');
    expect(phone.pantry).toEqual([]);
  });

  it.each(['user-token-expired', 'network-request-failed'])(
    'does not report a deletion as done when the SDK signed out by itself (%s)',
    async (code) => {
      const { service, phone, auth, firebase } = setup(linked);
      auth.deleteUser.mockImplementation(async () => {
        firebase.user = null;
        throw authError(code);
      });

      expect(await service.deleteAccount()).toEqual({ ok: false, reason: 'failed' });

      expect(phone.states).toEqual(['deleting', 'linked', 'expired']);
      expect(phone.requeued).toBe(true);
      expect(itemIds(phone.pantry)).toEqual(['local']);
    },
  );

  it('keeps the data when the session expired during a deletion', async () => {
    const { service, phone, auth } = setup(linked);
    auth.deleteUser.mockRejectedValue(authError('user-token-expired'));

    expect(await service.deleteAccount()).toEqual({ ok: false, reason: 'failed' });

    expect(phone.states).toEqual(['deleting', 'linked', 'expired']);
    expect(itemIds(phone.pantry)).toEqual(['local']);
  });

  it('clears the phone when the deletion fails because the account is already gone', async () => {
    const { service, phone, auth } = setup(linked);
    auth.deleteUser.mockRejectedValue(authError('user-not-found'));

    expect(await service.deleteAccount()).toEqual({ ok: true });

    expect(phone.states).toEqual(['deleting', 'guest']);
    expect(phone.pantry).toEqual([]);
  });

  it('remembers the failure, also after a restart', async () => {
    const { service, phone, cloud } = setup(linked);
    cloud.deleteAllDocs.mockRejectedValue(new Error('unavailable'));

    await service.deleteAccount();
    await service.restore();

    expect(phone.snapshot).toMatchObject({ state: 'linked', deletionFailed: true });
  });

  it('forgets the failure when a new attempt starts, and after it succeeds', async () => {
    const { service, phone, cloud, identity } = setup(linked);
    cloud.deleteAllDocs.mockRejectedValueOnce(new Error('unavailable'));
    await service.deleteAccount();
    const flagDuringAttempt: boolean[] = [];
    cloud.deleteAllDocs.mockImplementation(async () => {
      flagDuringAttempt.push(phone.snapshot.deletionFailed);
    });

    expect(await service.deleteAccount()).toEqual({ ok: true });

    expect(identity.signIn).toHaveBeenCalledTimes(2);
    expect(flagDuringAttempt).toEqual([false]);
    expect(phone.snapshot).toMatchObject({ state: 'guest', deletionFailed: false });
  });

  it('keeps the notice when the user cancels Google on a retry', async () => {
    const { service, phone, cloud, identity } = setup(linked);
    cloud.deleteAllDocs.mockRejectedValue(new Error('unavailable'));
    await service.deleteAccount();
    identity.signIn.mockResolvedValue({ status: 'cancelled' });

    expect(await service.deleteAccount()).toEqual({ ok: false, reason: 'cancelled' });

    expect(phone.snapshot).toMatchObject({ state: 'linked', deletionFailed: true });
  });

  it('retries a stalled deletion by asking the server first, then Google again', async () => {
    const { service, phone, auth, identity } = setup({ ...linked, state: 'deleting' });

    expect(await service.deleteAccount()).toEqual({ ok: true });

    expect(auth.reauthenticate).toHaveBeenCalledTimes(1);
    expect(identity.signIn).toHaveBeenCalledTimes(1);
    expect(phone.states).toEqual(['linked', 'deleting', 'guest']);
  });

  it('only clears the phone when the stalled deletion had finished', async () => {
    const { service, phone, identity } = setup({ ...linked, state: 'deleting', user: null });

    expect(await service.deleteAccount()).toEqual({ ok: true });

    expect(identity.signIn).not.toHaveBeenCalled();
    expect(phone.snapshot.state).toBe('guest');
  });

  it('asks nothing while the server cannot be reached', async () => {
    const { service, phone, auth, identity } = setup({ ...linked, state: 'deleting' });
    auth.checkSession.mockRejectedValue(authError('network-request-failed'));

    expect(await service.deleteAccount()).toEqual({ ok: false, reason: 'failed' });

    expect(identity.signIn).not.toHaveBeenCalled();
    expect(phone.snapshot.state).toBe('deleting');
  });
});

describe('restoring after a restart', () => {
  const connecting: Scenario = { state: 'connecting' };

  it.each<[string, Scenario, AccountState, string[]]>([
    ['a sign-in that never reached Google', connecting, 'guest', ['local']],
    ['a link that was not saved', { ...connecting, user: googleUser() }, 'linked', ['local']],
    [
      'a sign-in interrupted after the anonymous docs were deleted',
      { ...connecting, user: googleUser(), anonymousDocsDeleted: true },
      'linked',
      ['local'],
    ],
    [
      'a sign-in into a recreated account',
      { ...connecting, uid: 'uid-old', profile: ANA, user: googleUser('uid-new') },
      'linked',
      [],
    ],
    ['combining', { state: 'merging', profile: ANA, user: googleUser() }, 'linked', ['local']],
    ['signing out', { ...linked, state: 'leaving' }, 'guest', []],
    ['deleting, with the user already gone', { ...linked, state: 'deleting', user: null }, 'guest', []],
    ['deleting, with the account still there', { ...linked, state: 'deleting' }, 'linked', ['local']],
    ['a login iOS kept after a reinstall', { user: googleUser() }, 'linked', ['local']],
    ['a plain guest', {}, 'guest', ['local']],
  ])('settles %s', async (_name, scenario, state, ids) => {
    const { service, phone } = setup(scenario);

    await service.restore();

    expect(phone.snapshot.state).toBe(state);
    expect(itemIds(phone.pantry)).toEqual(ids);
  });

  it('keeps deleting while the server cannot be reached', async () => {
    const { service, phone, auth } = setup({ ...linked, state: 'deleting' });
    auth.checkSession.mockRejectedValue(authError('network-request-failed'));

    await service.restore();

    expect(phone.snapshot.state).toBe('deleting');
    expect(itemIds(phone.pantry)).toEqual(['local']);
  });

  it('keeps the data and expires when the session ran out while deleting', async () => {
    const { service, phone, auth } = setup({ ...linked, state: 'deleting' });
    auth.checkSession.mockRejectedValue(authError('user-token-expired'));

    await service.restore();

    expect(phone.states).toEqual(['linked', 'expired']);
    expect(itemIds(phone.pantry)).toEqual(['local']);
  });
});

describe('G4', () => {
  const nativeAuth = (currentUser: { uid: string; isAnonymous?: boolean } | null) =>
    ({ currentUser }) as unknown as Parameters<typeof firebaseSession>[0];

  it('never creates an anonymous user outside guest', async () => {
    const states: AccountState[] = ['connecting', 'linked', 'merging', 'leaving', 'deleting', 'expired'];
    for (const state of states) {
      const session = firebaseSession(nativeAuth(null), {
        getAccountState: async () => state,
        onSessionLost: () => {},
        onSavedLogin: () => {},
        prepareGuestUpload: async () => {},
      });
      expect(await session.getToken()).toBeNull();
      expect(await session.refresh()).toBeNull();
    }
    expect(mockSignInAnonymously).not.toHaveBeenCalled();

    const guestSession = firebaseSession(nativeAuth(null), {
      getAccountState: async () => 'guest',
      onSessionLost: () => {},
      onSavedLogin: () => {},
      prepareGuestUpload: async () => {},
    });
    expect(await guestSession.getToken()).toBe('token');
    expect(mockSignInAnonymously).toHaveBeenCalledTimes(1);
  });

  it('gives a guest on a Google account no token and reports the saved login', async () => {
    const onSavedLogin = jest.fn();
    const session = firebaseSession(nativeAuth({ uid: 'uid-ana', isAnonymous: false }), {
      getAccountState: async () => 'guest',
      onSessionLost: () => {},
      onSavedLogin,
      prepareGuestUpload: async () => {},
    });

    expect(await session.getToken()).toBeNull();
    expect(await session.refresh()).toBeNull();

    expect(onSavedLogin).toHaveBeenCalledTimes(2);
    expect(mockSignInAnonymously).not.toHaveBeenCalled();
  });

  it('deleted elsewhere clears without pushing', async () => {
    const { service, phone } = setup(linked);
    mockReload.mockRejectedValue(authError('user-not-found'));
    const lost: ('deleted' | 'expired')[] = [];
    const push = jest.fn();
    const outbox = new MemoryOutbox();
    outbox.add({
      id: 'op',
      entity: 'pantry',
      entityId: 'local',
      kind: 'upsert',
      payload: JSON.stringify(milk('local')),
      attempts: 0,
      nextAttemptAt: 0,
      status: 'pending',
      lastError: null,
      createdAt: 1,
    });
    const engine = new SyncEngine({
      outbox,
      api: { push, pull: jest.fn() } as unknown as RemoteApi,
      session: firebaseSession(nativeAuth({ uid: 'uid-ana' }), {
        getAccountState: async () => phone.snapshot.state,
        onSessionLost: (reason) => lost.push(reason),
        onSavedLogin: () => {},
        prepareGuestUpload: async () => {},
      }),
      replica: new MemoryReplica(outbox),
      isOnline: async () => true,
      isLowPowerMode: () => false,
    });

    expect((await engine.flush()).skipped).toBe('signed-out');
    expect(lost).toEqual(['deleted']);
    await service.handleSessionLoss(lost[0]);

    expect(push).not.toHaveBeenCalled();
    expect(phone.snapshot.state).toBe('guest');
    expect(phone.pantry).toEqual([]);
    expect(canSync(phone.snapshot.state)).toBe(true);
  });
});
