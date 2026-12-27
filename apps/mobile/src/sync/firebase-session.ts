import { type Auth, getIdToken, onAuthStateChanged, signInAnonymously, type User } from '@react-native-firebase/auth';

import type { Session } from './types';

/**
 * Session backed by Firebase anonymous auth. The SDK keeps the user in native storage,
 * so nothing is stored by the app.
 *
 * Never sign in before `authReady`: on a cold start `currentUser` is null until the native
 * SDK restores the saved user, and signing in then would create a new uid and orphan the
 * user's data.
 */
export function firebaseSession(auth: Auth): Session {
  let stopListening: (() => void) | undefined;
  const authReady = new Promise<void>((resolve) => {
    stopListening = onAuthStateChanged(auth, () => resolve());
  });
  void authReady.then(() => stopListening?.());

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

  return {
    async getToken() {
      try {
        await authReady;
        return await getIdToken(await currentOrNewUser());
      } catch (error) {
        console.warn('[sync] sign-in failed', error);
        return null;
      }
    },

    async refresh() {
      try {
        const user = auth.currentUser;
        return user ? await getIdToken(user, true) : null;
      } catch (error) {
        console.warn('[sync] token refresh failed', error);
        return null;
      }
    },
  };
}
