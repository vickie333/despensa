import { resolveSignIn } from '@/account/sign-in-outcome';

const stored = { uid: 'uid-1', googleId: 'google-ana' };

describe('resolveSignIn', () => {
  it('recognizes the same account', () => {
    expect(resolveSignIn({ stored, uid: 'uid-1', googleId: 'google-ana' })).toBe('same-account');
  });

  it('notices that the account was deleted and created again', () => {
    expect(resolveSignIn({ stored, uid: 'uid-2', googleId: 'google-ana' })).toBe('account-recreated');
  });

  it('treats another Google account as another account', () => {
    expect(resolveSignIn({ stored, uid: 'uid-2', googleId: 'google-leo' })).toBe('other-account');
  });

  it('treats a phone that was never linked as meeting another account', () => {
    expect(resolveSignIn({ stored: null, uid: 'uid-1', googleId: 'google-ana' })).toBe('other-account');
  });
});
