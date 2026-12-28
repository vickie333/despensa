import {
  type AccountFailure,
  type AccountProfile,
  type AccountResult,
  type AccountSnapshot,
  type AccountStore,
  type AuthGateway,
  type AuthUser,
  type CloudData,
  type GoogleIdentity,
  GoogleNotConfiguredError,
  RequestTimeoutError,
  type SignInOptions,
} from './account-types';
import { authErrorCode, classifySessionError } from './session-loss';
import { resolveSignIn, type StoredAccount } from './sign-in-outcome';

export interface AccountServiceDeps {
  store: AccountStore;
  auth: AuthGateway;
  cloud: CloudData;
  identity: GoogleIdentity;
  isOnline: () => Promise<boolean>;
  /** Resolves when the sync run in progress, if any, has finished. */
  waitForSyncIdle: () => Promise<void>;
  /** Called after every persisted change, and when an action starts and ends. */
  onChange: (busy: boolean) => Promise<void>;
}

export interface AccountService {
  /** Finishes what a restart interrupted. Run once, before the first sync. */
  restore(): Promise<AccountResult>;
  /** Continues combining, signing out or deleting. Does nothing in other states. */
  resume(): Promise<AccountResult>;
  signIn(options: SignInOptions): Promise<AccountResult>;
  signOut(): Promise<AccountResult>;
  /** Also the "Try again" after a deletion that stalled or failed. */
  deleteAccount(): Promise<AccountResult>;
  handleSessionLoss(reason: 'deleted' | 'expired'): Promise<AccountResult>;
}

type GoogleUser = AuthUser & { googleProfile: AccountProfile };

const SUCCESS: AccountResult = { ok: true };
const failure = (reason: AccountFailure): AccountResult => ({ ok: false, reason });

function failureReason(error: unknown): AccountFailure {
  if (error instanceof GoogleNotConfiguredError) return 'not-configured';
  if (authErrorCode(error) === 'user-mismatch') return 'user-mismatch';
  return 'failed';
}

function isGoogleUser(user: AuthUser | null): user is GoogleUser {
  return user !== null && !user.isAnonymous && user.googleProfile !== null;
}

function storedAccount({ uid, profile }: AccountSnapshot): StoredAccount | null {
  return uid && profile ? { uid, googleId: profile.googleId } : null;
}

/** The account flows. Each follows the statechart in `account-state.ts`. */
export function createAccountService(deps: AccountServiceDeps): AccountService {
  const { store, auth, cloud, identity, isOnline, waitForSyncIdle, onChange } = deps;

  let running: Promise<AccountResult> | null = null;

  const runAction = async (action: () => Promise<AccountResult>): Promise<AccountResult> => {
    try {
      await onChange(true);
      return await action();
    } catch (error) {
      console.warn('[account] action failed', error);
      return failure(failureReason(error));
    } finally {
      running = null;
      await onChange(false);
    }
  };

  /** One action at a time: a call while one runs gets the same promise. */
  const runExclusive = (action: () => Promise<AccountResult>): Promise<AccountResult> => {
    running ??= runAction(action);
    return running;
  };

  const commit = async (write: Promise<void>) => {
    await write;
    await onChange(true);
  };

  /** Best effort: the phone must be cleared even if Google's SDK fails. */
  const signOutOfGoogle = async () => {
    try {
      await identity.signOut();
    } catch (error) {
      console.warn('[account] Google sign-out failed', error);
    }
  };

  /** The account is gone: nothing of it stays on the phone, and nothing is uploaded (D23). */
  const clearDeletedAccount = async (): Promise<AccountResult> => {
    await auth.signOut();
    await signOutOfGoogle();
    await commit(store.clearAndBecomeGuest());
    return SUCCESS;
  };

  const abandonConnecting = async () => {
    const { state, uid } = await store.read();
    if (state !== 'connecting') return;
    // Firebase may already be on an account this phone's data does not belong to.
    const user = await auth.currentUser();
    if (user && !user.isAnonymous && user.uid !== uid) await auth.signOut();
    await commit(store.cancelConnecting());
  };

  const mergePantries = async (): Promise<AccountResult> => {
    try {
      await auth.checkSession();
    } catch (error) {
      if (classifySessionError(error) === 'unavailable') return failure('failed');
      await commit(store.markExpired());
      return failure('failed');
    }

    const user = await auth.currentUser();
    const profile = (await store.read()).mergingProfile ?? user?.googleProfile;
    if (!user || !profile) {
      await commit(store.markExpired());
      return failure('failed');
    }
    const remoteDocs = await cloud.pullAll();
    await commit(store.finishMerge(remoteDocs, profile, user.uid));
    return SUCCESS;
  };

  /** This phone's data is not yet the account's: add one to the other. */
  const combineWith = async (profile: AccountProfile): Promise<AccountResult> => {
    await commit(store.beginMerging(profile));
    return mergePantries();
  };

  /** Firebase is on the Google account: decide what happens to the data on this phone. */
  const settleSignedIn = async (profile: AccountProfile): Promise<AccountResult> => {
    const user = await auth.currentUser();
    if (!user) throw new Error('No user after signing in');
    const stored = storedAccount(await store.read());
    const outcome = resolveSignIn({ stored, uid: user.uid, googleId: profile.googleId });

    if (outcome === 'same-account') {
      await commit(store.finishLink(profile, user.uid));
      return SUCCESS;
    }
    if (outcome === 'account-recreated') {
      await commit(store.clearAndFinishLink(profile, user.uid));
      return SUCCESS;
    }
    return combineWith(profile);
  };

  /** False when the user keeps this phone's pantry out of an account it does not belong to. */
  const mayUseAccount = async (next: AccountProfile, { confirmCombine }: SignInOptions): Promise<boolean> => {
    const { profile: previous } = await store.read();
    if (!previous || previous.googleId === next.googleId) return true;
    return confirmCombine({ previous: previous.email, next: next.email });
  };

  const connect = async (wasGuest: boolean, options: SignInOptions): Promise<AccountResult> => {
    await waitForSyncIdle();
    const google = await identity.signIn();
    // Asked before any Firebase call, so declining leaves both accounts as they were.
    if (google.status === 'cancelled' || !(await mayUseAccount(google.profile, options))) {
      await abandonConnecting();
      return failure('cancelled');
    }

    const user = await auth.currentUser();
    if (wasGuest && user?.isAnonymous) {
      if ((await auth.link(google.idToken)) === 'linked') {
        await commit(store.finishFirstLink(google.profile, user.uid));
        return SUCCESS;
      }
      // Marked first, so a deletion that stops halfway is also uploaded again.
      await store.markAnonymousDocsDeleted();
      await cloud.deleteAllDocs();
    }
    await auth.signIn(google.idToken);
    return settleSignedIn(google.profile);
  };

  const finishLeaving = async (): Promise<AccountResult> => {
    await auth.signOut();
    await signOutOfGoogle();
    await commit(store.clearAndBecomeGuest());
    return SUCCESS;
  };

  /** The session ended during a deletion: keep the data, and ask to sign in again. */
  const expireFailedDeletion = async (): Promise<AccountResult> => {
    await commit(store.failDeleting());
    await commit(store.markExpired());
    return failure('failed');
  };

  /** A deletion that did not finish: clear the phone if the account is gone, else keep it. */
  const settleDeleting = async (): Promise<AccountResult> => {
    if (!(await auth.currentUser())) return clearDeletedAccount();

    try {
      await auth.checkSession();
    } catch (error) {
      const sessionError = classifySessionError(error);
      if (sessionError === 'deleted') return clearDeletedAccount();
      if (sessionError === 'unavailable') return failure('failed');
      return expireFailedDeletion();
    }
    await commit(store.failDeleting());
    return failure('failed');
  };

  /**
   * A deletion request failed. The error is read before the current user: the SDK also signs out
   * by itself when a session is disabled or expired, which does not mean the account is gone.
   */
  const settleFailedDeletion = async (error: unknown): Promise<AccountResult> => {
    const sessionError = classifySessionError(error);
    if (sessionError === 'deleted') return clearDeletedAccount();
    if (sessionError === 'expired' || !(await auth.currentUser())) return expireFailedDeletion();

    const settled = await settleDeleting();
    return settled.ok ? settled : failure(failureReason(error));
  };

  const resumeFromState = async (): Promise<AccountResult> => {
    const { state } = await store.read();
    if (state === 'merging') return mergePantries();
    if (state === 'leaving') return finishLeaving();
    if (state === 'deleting') return settleDeleting();
    return SUCCESS;
  };

  /** The app closed during a sign-in. */
  const settleInterruptedSignIn = async (snapshot: AccountSnapshot): Promise<AccountResult> => {
    const user = await auth.currentUser();
    if (!isGoogleUser(user)) {
      await commit(store.cancelConnecting());
      return SUCCESS;
    }
    // With the anonymous docs deleted, the sign-in was going to another account: combine.
    if (!snapshot.anonymousDocsDeleted && storedAccount(snapshot)) return settleSignedIn(user.googleProfile);
    // After a plain link the ids already match, so combining changes nothing.
    return combineWith(user.googleProfile);
  };

  /**
   * A guest whose phone already holds a Google login: after a crash, an iOS reinstall, or a
   * sign-in that ended after its deadline.
   */
  const adoptSavedLogin = async (): Promise<AccountResult> => {
    const user = await auth.currentUser();
    if (!isGoogleUser(user)) return SUCCESS;
    await commit(store.beginConnecting());
    await waitForSyncIdle();
    return combineWith(user.googleProfile);
  };

  const deleteLinkedAccount = (): Promise<AccountResult> =>
    runExclusive(async () => {
      if ((await store.read()).state !== 'linked') return failure('failed');
      if (!(await isOnline())) return failure('offline');

      const google = await identity.signIn();
      if (google.status === 'cancelled') return failure('cancelled');
      await auth.reauthenticate(google.idToken);

      await commit(store.beginDeleting());
      try {
        await waitForSyncIdle();
        await cloud.deleteAllDocs();
        await auth.deleteUser();
      } catch (error) {
        console.warn('[account] delete failed', error);
        // The request may still succeed, and uploading again now could leave docs nobody can
        // delete. The state stays `deleting` until `resume()` asks the server how it ended.
        if (error instanceof RequestTimeoutError) return failure('failed');
        return settleFailedDeletion(error);
      }
      return clearDeletedAccount();
    });

  const deleteAccount = async (): Promise<AccountResult> => {
    if ((await store.read()).state === 'deleting') {
      // Ask the server first: the account may be gone already.
      const settled = await runExclusive(resumeFromState);
      if ((await store.read()).state !== 'linked') return settled;
    }
    return deleteLinkedAccount();
  };

  return {
    restore: () =>
      runExclusive(async () => {
        const snapshot = await store.read();
        if (snapshot.state === 'connecting') return settleInterruptedSignIn(snapshot);
        if (snapshot.state === 'guest') return adoptSavedLogin();
        return resumeFromState();
      }),

    resume: () => runExclusive(resumeFromState),

    signIn: (options) =>
      runExclusive(async () => {
        const { state } = await store.read();
        if (state !== 'guest' && state !== 'expired') return failure('failed');
        if (!(await isOnline())) return failure('offline');

        await commit(store.beginConnecting());
        try {
          return await connect(state === 'guest', options);
        } catch (error) {
          await abandonConnecting();
          throw error;
        }
      }),

    signOut: () =>
      runExclusive(async () => {
        const { state } = await store.read();
        if (state !== 'linked' && state !== 'expired') return failure('failed');
        await commit(store.beginLeaving());
        await waitForSyncIdle();
        return finishLeaving();
      }),

    deleteAccount,

    handleSessionLoss: (reason) =>
      runExclusive(async () => {
        const { state } = await store.read();
        // Only a linked account can be lost: in other states an action is already dealing with it.
        if (state !== 'linked') return SUCCESS;
        if (reason === 'deleted') return clearDeletedAccount();
        await commit(store.markExpired());
        return SUCCESS;
      }),
  };
}
