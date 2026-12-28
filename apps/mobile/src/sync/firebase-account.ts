import {
  type Auth,
  deleteUser,
  GoogleAuthProvider,
  linkWithCredential,
  reauthenticateWithCredential,
  reload,
  signInWithCredential,
  signOut,
  type User,
} from '@react-native-firebase/auth';
import {
  collection,
  type Firestore,
  getDocsFromServer,
  limit,
  query,
  runTransaction,
} from '@react-native-firebase/firestore';

import { type AuthGateway, type AuthUser, type CloudData, RequestTimeoutError } from '@/account/account-types';
import { authErrorCode } from '@/account/session-loss';

import { whenAuthReady } from './firebase-session';
import { FirestoreRemote } from './firestore-remote';
import type { EntityType } from './types';

/** Firestore writes wait forever offline, so every account request gets a deadline. */
const ACCOUNT_REQUEST_TIMEOUT_MS = 20_000;
/** A Firestore transaction holds at most this many writes. */
const DELETE_PAGE_SIZE = 500;
const ENTITIES: EntityType[] = ['pantry', 'shopping'];
const ALREADY_IN_USE_CODES = ['credential-already-in-use', 'email-already-in-use'];

function withTimeout<T>(request: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new RequestTimeoutError()), ACCOUNT_REQUEST_TIMEOUT_MS);
    request.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

function toAuthUser(user: User): AuthUser {
  const google = user.providerData.find((provider) => provider.providerId === 'google.com');
  const email = google?.email ?? user.email ?? '';
  return {
    uid: user.uid,
    isAnonymous: user.isAnonymous,
    googleProfile: google ? { googleId: google.uid, name: google.displayName ?? email, email } : null,
  };
}

/** The account side of Firebase: sign-in methods and the whole cloud copy of the user's data. */
export function firebaseAccount(auth: Auth, firestore: Firestore): AuthGateway & CloudData {
  // The deadline is per page: a large account on a slow network still finishes.
  const remote = new FirestoreRemote(firestore, () => auth.currentUser?.uid ?? null, withTimeout);

  const requireUser = (): User => {
    const user = auth.currentUser;
    if (!user) throw Object.assign(new Error('No user signed in'), { code: 'auth/no-current-user' });
    return user;
  };

  const runningDeletes = new Set<Promise<unknown>>();
  /** A delete keeps running after its deadline, so it is remembered until it really ends. */
  const runDelete = <T>(request: Promise<T>): Promise<T> => {
    runningDeletes.add(request);
    const forget = () => runningDeletes.delete(request);
    request.then(forget, forget);
    return withTimeout(request);
  };

  const deleteCollection = async (uid: string, entity: EntityType) => {
    const entityCollection = collection(firestore, 'users', uid, entity);
    while (true) {
      const page = await withTimeout(getDocsFromServer(query(entityCollection, limit(DELETE_PAGE_SIZE))));
      if (page.docs.length === 0) return;
      // A transaction needs the server and is never queued offline, unlike a batch. It can still
      // end after its deadline: `runningDeletes` covers that.
      await runDelete(
        runTransaction(firestore, async (transaction) => {
          for (const snapshot of page.docs) transaction.delete(snapshot.ref);
        }),
      );
    }
  };

  return {
    async currentUser() {
      await whenAuthReady(auth);
      return auth.currentUser ? toAuthUser(auth.currentUser) : null;
    },

    async link(idToken) {
      try {
        await withTimeout(linkWithCredential(requireUser(), GoogleAuthProvider.credential(idToken)));
        return 'linked';
      } catch (error) {
        if (ALREADY_IN_USE_CODES.includes(authErrorCode(error) ?? '')) return 'already-in-use';
        throw error;
      }
    },

    async signIn(idToken) {
      await withTimeout(signInWithCredential(auth, GoogleAuthProvider.credential(idToken)));
    },

    async reauthenticate(idToken) {
      await withTimeout(reauthenticateWithCredential(requireUser(), GoogleAuthProvider.credential(idToken)));
    },

    async deleteUser() {
      await runDelete(deleteUser(requireUser()));
    },

    async checkSession() {
      // How a running delete ends is not known yet. Answering now could upload everything again,
      // and a delete that lands after that leaves docs nobody can delete.
      if (runningDeletes.size > 0) throw new RequestTimeoutError();
      await withTimeout(reload(requireUser()));
    },

    async signOut() {
      try {
        await signOut(auth);
      } catch (error) {
        if (authErrorCode(error) !== 'no-current-user') throw error;
      }
    },

    pullAll: () => remote.pull(0),

    async deleteAllDocs() {
      const { uid } = requireUser();
      for (const entity of ENTITIES) await deleteCollection(uid, entity);
    },

    hasRunningDelete: () => runningDeletes.size > 0,
  };
}
