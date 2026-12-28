import {
  type Auth,
  getIdToken,
  onAuthStateChanged,
  reload,
  signInAnonymously,
  type User,
} from '@react-native-firebase/auth';

import { type AccountState, canSync } from '@/account/account-state';
import { classifySessionError } from '@/account/session-loss';

import type { Session } from './types';

export interface SessionOptions {
  getAccountState: () => Promise<AccountState>;
  /** Called when the linked account can no longer be used. */
  onSessionLost: (reason: 'deleted' | 'expired') => void;
  /** Called when a guest's Firebase user is a Google one: a sign-in that ended too late. */
  onSavedLogin: () => void;
  /** Queues what this anonymous user may not have yet. Ends before the guest's token is given. */
  prepareGuestUpload: (uid: string) => Promise<void>;
}

let authReady: Promise<void> | null = null;

/**
 * Resolves once the native SDK has restored the saved user. On a cold start `currentUser` is
 * null until then, so signing in or reading the user earlier would create a new uid and
 * orphan the user's data.
 */
export function whenAuthReady(auth: Auth): Promise<void> {
  if (authReady) return authReady;

  let stopListening: (() => void) | undefined;
  authReady = new Promise<void>((resolve) => {
    stopListening = onAuthStateChanged(auth, () => resolve());
  });
  void authReady.then(() => stopListening?.());
  return authReady;
}

/**
 * The session the sync engine uses. The SDK keeps the user in native storage, so nothing is
 * stored by the app.
 *
 * Only a guest signs in anonymously (G4), and a guest sends nothing as a Google user: that
 * account has not been combined with the phone yet. A linked user is checked with the server first, so
 * a deletion on another phone is noticed before anything is sent. In any other account state
 * there is no token, and nothing is sent.
 *
 * Before a guest gets a token, the rows are queued if the anonymous user is a new one, so they
 * go out in the same run.
 *
 * `syncUid` is who to send to: the user the last token was issued for, or null once Firebase
 * is on another user, so a sign-in that lands during a run cannot redirect what is left of it.
 */
export function firebaseSession(auth: Auth, options: SessionOptions): Session & { syncUid(): string | null } {
  const { getAccountState, onSessionLost, onSavedLogin, prepareGuestUpload } = options;
  // Listen from the start, so the restored user is not missed.
  void whenAuthReady(auth);

  /** Two callers share one sign-in, so a race never creates two anonymous users. */
  let signingIn: Promise<User> | null = null;
  const currentOrNewUser = async (): Promise<User> => {
    if (auth.currentUser) return auth.currentUser;
    signingIn ??= signInAnonymously(auth)
      .then((credential) => credential.user)
      .finally(() => {
        signingIn = null;
      });
    return signingIn;
  };

  const reportIfLost = (error: unknown) => {
    const sessionError = classifySessionError(error);
    if (sessionError !== 'unavailable') onSessionLost(sessionError);
  };

  /** The linked user, or null after reporting that the SDK has signed it out. */
  const linkedUser = (): User | null => {
    if (!auth.currentUser) onSessionLost('expired');
    return auth.currentUser;
  };

  /** The guest's user, or null after reporting that Firebase is on a Google account. */
  const guestUser = (user: User | null): User | null => {
    if (!user || user.isAnonymous) return user;
    onSavedLogin();
    return null;
  };

  /** The user the last token was issued for. Null when no token was given. */
  let tokenUid: string | null = null;
  const issueToken = async (user: User | null, forceRefresh = false): Promise<string | null> => {
    if (!user) return null;
    const token = await getIdToken(user, forceRefresh);
    tokenUid = user.uid;
    return token;
  };

  /** The engine reads the outbox after the token, so the queued rows go out in this run. */
  const guestToken = async (): Promise<string | null> => {
    const user = guestUser(await currentOrNewUser());
    // `guestUser` only returns an anonymous user: nothing is queued for a Google account.
    if (user) await prepareGuestUpload(user.uid);
    return issueToken(user);
  };

  const tokenFor = async (state: AccountState): Promise<string | null> => {
    if (state === 'guest') return guestToken();

    const user = linkedUser();
    if (!user) return null;
    await reload(user);
    return issueToken(linkedUser());
  };

  return {
    syncUid: () => (auth.currentUser?.uid === tokenUid ? tokenUid : null),

    async getToken() {
      tokenUid = null;
      try {
        await whenAuthReady(auth);
        const state = await getAccountState();
        return canSync(state) ? await tokenFor(state) : null;
      } catch (error) {
        console.warn('[sync] sign-in failed', error);
        reportIfLost(error);
        return null;
      }
    },

    async refresh() {
      tokenUid = null;
      try {
        const state = await getAccountState();
        if (!canSync(state)) return null;
        const user = state === 'linked' ? linkedUser() : guestUser(auth.currentUser);
        return await issueToken(user, true);
      } catch (error) {
        console.warn('[sync] token refresh failed', error);
        reportIfLost(error);
        return null;
      }
    },
  };
}
