/** Where this phone stands with its account. `guest` is an install nobody has signed in on. */
export const ACCOUNT_STATES = ['guest', 'connecting', 'linked', 'merging', 'leaving', 'deleting', 'expired'] as const;

export type AccountState = (typeof ACCOUNT_STATES)[number];

/** The statechart: every legal move. Anything else is a bug. */
export const ACCOUNT_TRANSITIONS: Record<AccountState, readonly AccountState[]> = {
  guest: ['connecting'],
  connecting: ['guest', 'expired', 'linked', 'merging'],
  merging: ['linked', 'expired'],
  linked: ['leaving', 'deleting', 'expired', 'guest'],
  leaving: ['guest'],
  deleting: ['linked', 'guest'],
  expired: ['connecting', 'leaving'],
};

export class IllegalAccountTransitionError extends Error {
  constructor(from: AccountState, to: AccountState) {
    super(`Illegal account transition from ${from} to ${to}`);
    this.name = 'IllegalAccountTransitionError';
  }
}

export function assertAccountTransition(from: AccountState, to: AccountState): void {
  if (!ACCOUNT_TRANSITIONS[from].includes(to)) throw new IllegalAccountTransitionError(from, to);
}

export function isAccountState(value: string): value is AccountState {
  return (ACCOUNT_STATES as readonly string[]).includes(value);
}

/** Changes are sent and downloaded only in these states. */
export function canSync(state: AccountState): boolean {
  return state === 'guest' || state === 'linked';
}

/** An operation that survives a restart and has to be finished before sync can run again. */
export function needsResume(state: AccountState): boolean {
  return state === 'merging' || state === 'leaving' || state === 'deleting';
}
