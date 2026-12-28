import type { RemoteDoc } from '@/sync/types';

import type { AccountState } from './account-state';

export interface AccountProfile {
  googleId: string;
  name: string;
  email: string;
}

export type GoogleSignInResult =
  | { status: 'success'; idToken: string; profile: AccountProfile }
  | { status: 'cancelled' };

export interface GoogleIdentity {
  signIn(): Promise<GoogleSignInResult>;
  signOut(): Promise<void>;
}

/** Thrown when the build has no Google OAuth client. */
export class GoogleNotConfiguredError extends Error {
  constructor() {
    super('Google sign-in is not configured in this build');
    this.name = 'GoogleNotConfiguredError';
  }
}

/** A request that got no answer in time. It may still succeed later. */
export class RequestTimeoutError extends Error {
  constructor() {
    super('The request timed out');
    this.name = 'RequestTimeoutError';
  }
}

export interface AuthUser {
  uid: string;
  isAnonymous: boolean;
  /** Null for an anonymous user. */
  googleProfile: AccountProfile | null;
}

export interface AuthGateway {
  /** The signed-in user, once the saved session has been restored. */
  currentUser(): Promise<AuthUser | null>;
  /** Turns the current anonymous user into a Google one. */
  link(idToken: string): Promise<'linked' | 'already-in-use'>;
  signIn(idToken: string): Promise<void>;
  reauthenticate(idToken: string): Promise<void>;
  deleteUser(): Promise<void>;
  /** Asks the server about the current user. Throws when the session is not valid. */
  checkSession(): Promise<void>;
  signOut(): Promise<void>;
}

export interface CloudData {
  /** Every doc of the current user, tombstones included. */
  pullAll(): Promise<RemoteDoc[]>;
  deleteAllDocs(): Promise<void>;
  /** A delete that has not ended yet, even if its deadline passed. */
  hasRunningDelete(): boolean;
}

export interface AccountSnapshot {
  state: AccountState;
  /** Set only once the phone's data belongs to this account. */
  uid: string | null;
  /** The account of `uid`. */
  profile: AccountProfile | null;
  /** The account this phone's data is being combined with. */
  mergingProfile: AccountProfile | null;
  anonymousDocsDeleted: boolean;
  /** The last deletion failed, and the user has neither retried nor left the message. */
  deletionFailed: boolean;
  inviteDismissed: boolean;
}

/** The persisted account. Each method is one SQLite transaction. */
export interface AccountStore {
  read(): Promise<AccountSnapshot>;
  beginConnecting(): Promise<void>;
  beginMerging(profile: AccountProfile): Promise<void>;
  beginLeaving(): Promise<void>;
  beginDeleting(): Promise<void>;
  markExpired(): Promise<void>;
  markAnonymousDocsDeleted(): Promise<void>;
  /** Queues every row when the guest's anonymous uid is not the one they were last queued for. */
  prepareGuestUpload(uid: string): Promise<void>;
  /** A guest's anonymous user became this account: every row is queued, in case the account lacks it. */
  finishFirstLink(profile: AccountProfile, uid: string): Promise<void>;
  /** The same account signed in again: the queue already holds what it lacks. */
  finishLink(profile: AccountProfile, uid: string): Promise<void>;
  cancelConnecting(): Promise<void>;
  finishMerge(remoteDocs: RemoteDoc[], profile: AccountProfile, uid: string): Promise<void>;
  failDeleting(): Promise<void>;
  clearAndBecomeGuest(): Promise<void>;
  clearAndFinishLink(profile: AccountProfile, uid: string): Promise<void>;
  dismissInvite(): Promise<void>;
  dismissDeletionFailure(): Promise<void>;
  /** What exists only on this phone, and would be lost by clearing it. */
  countUnsynced(): Promise<UnsyncedData>;
}

export interface UnsyncedData {
  count: number;
  /** The pantry never reached an account: `count` is every item, not just the changes. */
  onlyCopy: boolean;
}

export interface AccountEmails {
  previous: string;
  next: string;
}

export interface SignInOptions {
  /** Asked before this phone's pantry is combined with another account than the one it belongs to. */
  confirmCombine: (emails: AccountEmails) => Promise<boolean>;
}

export type AccountFailure = 'offline' | 'cancelled' | 'not-configured' | 'user-mismatch' | 'failed';

export type AccountResult = { ok: true } | { ok: false; reason: AccountFailure };
