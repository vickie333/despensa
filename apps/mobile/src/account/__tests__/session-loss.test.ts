import { classifySessionError } from '@/account/session-loss';

describe('classifySessionError', () => {
  it('knows the account was deleted', () => {
    expect(classifySessionError({ code: 'auth/user-not-found' })).toBe('deleted');
  });

  it.each(['user-token-expired', 'invalid-user-token', 'user-disabled', 'no-current-user'])(
    'treats %s as an expired session',
    (code) => {
      expect(classifySessionError({ code: `auth/${code}` })).toBe('expired');
    },
  );

  it.each([{ code: 'auth/network-request-failed' }, { code: 'auth/quota-exceeded' }, new Error('timeout'), null])(
    'says nothing about the account on %p',
    (error) => {
      expect(classifySessionError(error)).toBe('unavailable');
    },
  );
});
