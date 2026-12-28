import { googleIdentityMode } from '@/account/google-identity-mode';

describe('googleIdentityMode', () => {
  it('uses the fake identity only for the emulator', () => {
    expect(googleIdentityMode('1', null)).toBe('fake');
    expect(googleIdentityMode('1', 'web-client')).toBe('fake');
  });

  it.each(['0', '', undefined, 'true'])('never fakes the identity when the flag is %p', (flag) => {
    expect(googleIdentityMode(flag, 'web-client')).toBe('google');
    expect(googleIdentityMode(flag, null)).toBe('not-configured');
  });
});
