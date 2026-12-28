/** The account this phone was linked to before the current sign-in. */
export interface StoredAccount {
  uid: string;
  googleId: string;
}

/**
 * - `same-account`: nothing changed, the local data belongs to it.
 * - `account-recreated`: same Google account, new uid. The old Despensa account was deleted,
 *   so the local data goes with it.
 * - `other-account`: an account this phone has not synced with: combine both pantries.
 */
export type SignInOutcome = 'same-account' | 'account-recreated' | 'other-account';

interface SignIn {
  stored: StoredAccount | null;
  uid: string;
  googleId: string;
}

export function resolveSignIn({ stored, uid, googleId }: SignIn): SignInOutcome {
  if (stored === null) return 'other-account';
  if (stored.uid === uid) return 'same-account';
  if (stored.googleId === googleId) return 'account-recreated';
  return 'other-account';
}
