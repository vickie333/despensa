import {
  ACCOUNT_STATES,
  type AccountState,
  assertAccountTransition,
  canSync,
  IllegalAccountTransitionError,
  needsResume,
} from '@/account/account-state';

/** The rows of the statechart table in the plan, written out so the map cannot drift from it. */
const LEGAL: [AccountState, AccountState][] = [
  ['guest', 'connecting'],
  ['connecting', 'guest'],
  ['connecting', 'expired'],
  ['connecting', 'linked'],
  ['connecting', 'merging'],
  ['merging', 'linked'],
  ['merging', 'expired'],
  ['linked', 'leaving'],
  ['linked', 'deleting'],
  ['linked', 'expired'],
  ['linked', 'guest'],
  ['leaving', 'guest'],
  ['deleting', 'linked'],
  ['deleting', 'guest'],
  ['expired', 'connecting'],
  ['expired', 'leaving'],
];

const isListed = (from: AccountState, to: AccountState) =>
  LEGAL.some(([legalFrom, legalTo]) => legalFrom === from && legalTo === to);

const ILLEGAL = ACCOUNT_STATES.flatMap((from) =>
  ACCOUNT_STATES.filter((to) => to !== from && !isListed(from, to)).map((to) => [from, to]),
);

describe('account statechart', () => {
  it.each(LEGAL)('allows %s -> %s', (from, to) => {
    expect(() => assertAccountTransition(from, to)).not.toThrow();
  });

  it.each(ILLEGAL)('refuses %s -> %s', (from, to) => {
    expect(() => assertAccountTransition(from, to)).toThrow(IllegalAccountTransitionError);
  });

  it('syncs only as a guest or linked', () => {
    expect(ACCOUNT_STATES.filter(canSync)).toEqual(['guest', 'linked']);
  });

  it('resumes the operations that survive a restart', () => {
    expect(ACCOUNT_STATES.filter(needsResume)).toEqual(['merging', 'leaving', 'deleting']);
  });
});
