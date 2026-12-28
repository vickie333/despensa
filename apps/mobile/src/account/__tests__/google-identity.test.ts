import { googleIdentity } from '@/account/google-identity';

const mockCalls: string[] = [];
let mockSignOutError: Error | null = null;
jest.mock('@react-native-google-signin/google-signin', () => ({
  GoogleSignin: {
    configure: () => {},
    hasPlayServices: async () => true,
    signOut: async () => {
      mockCalls.push('signOut');
      if (mockSignOutError) throw mockSignOutError;
    },
    signIn: async () => {
      mockCalls.push('signIn');
      const user = { id: 'google-ana', name: 'Ana', email: 'a@b.c' };
      return { type: 'success', data: { idToken: 'id-token', user } };
    },
  },
}));
jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: { extra: { googleWebClientId: 'web-client' } } },
}));

beforeEach(() => {
  mockCalls.length = 0;
  mockSignOutError = null;
});

describe('the Google identity of a real build', () => {
  it('forgets the remembered account before each sign-in, so Google asks which one', async () => {
    const identity = googleIdentity();

    await identity.signIn();
    await identity.signIn();

    expect(mockCalls).toEqual(['signOut', 'signIn', 'signOut', 'signIn']);
  });

  it('still signs in when forgetting fails', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    mockSignOutError = new Error('play services');

    expect(await googleIdentity().signIn()).toMatchObject({ status: 'success', idToken: 'id-token' });
  });
});
