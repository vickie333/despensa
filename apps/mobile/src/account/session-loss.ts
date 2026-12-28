/** `unavailable` (no network, quota) only skips the run: nothing is known about the account. */
export type SessionError = 'deleted' | 'expired' | 'unavailable';

const EXPIRED_CODES = ['user-token-expired', 'invalid-user-token', 'user-disabled', 'no-current-user'];

/** The Firebase Auth error code without its `auth/` prefix, or null. */
export function authErrorCode(error: unknown): string | null {
  if (typeof error !== 'object' || error === null) return null;
  const { code } = error as { code?: unknown };
  return typeof code === 'string' ? code.replace(/^auth\//, '') : null;
}

export function classifySessionError(error: unknown): SessionError {
  const code = authErrorCode(error);
  if (code === 'user-not-found') return 'deleted';
  if (code !== null && EXPIRED_CODES.includes(code)) return 'expired';
  return 'unavailable';
}
