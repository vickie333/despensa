import { GoogleSignin } from '@react-native-google-signin/google-signin';
import Constants from 'expo-constants';

import { type AccountProfile, type GoogleIdentity, GoogleNotConfiguredError } from './account-types';
import { googleIdentityMode } from './google-identity-mode';

const FAKE_PROFILE: AccountProfile = {
  googleId: 'emulator-ana',
  name: 'Ana Torres',
  email: 'ana.torres@example.com',
};
/** The Auth emulator accepts an unsigned token like this one. */
const FAKE_ID_TOKEN = JSON.stringify({ sub: FAKE_PROFILE.googleId, email: FAKE_PROFILE.email, email_verified: true });

/** Set by app.config.js from google-services.json. */
function readWebClientId(): string | null {
  const webClientId: unknown = Constants.expoConfig?.extra?.googleWebClientId;
  return typeof webClientId === 'string' ? webClientId : null;
}

const fakeIdentity: GoogleIdentity = {
  signIn: async () => ({ status: 'success', idToken: FAKE_ID_TOKEN, profile: FAKE_PROFILE }),
  signOut: async () => {},
};

const notConfiguredIdentity: GoogleIdentity = {
  async signIn() {
    console.warn('[account] Google sign-in is not set up: see "One-time Firebase setup" in README.md');
    throw new GoogleNotConfiguredError();
  },
  signOut: async () => {},
};

function nativeIdentity(webClientId: string): GoogleIdentity {
  let isConfigured = false;
  const configureOnce = () => {
    if (isConfigured) return;
    GoogleSignin.configure({ webClientId });
    isConfigured = true;
  };

  /**
   * Google Sign-In may return the account it remembers without asking. The user has to choose:
   * that prompt is also the only confirmation before deleting the account. This leaves the
   * Firebase session as it is.
   */
  const forgetRememberedAccount = async () => {
    try {
      await GoogleSignin.signOut();
    } catch (error) {
      console.warn('[account] could not forget the remembered Google account', error);
    }
  };

  return {
    async signIn() {
      configureOnce();
      await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
      await forgetRememberedAccount();
      const response = await GoogleSignin.signIn();
      if (response.type === 'cancelled') return { status: 'cancelled' };

      const { idToken, user } = response.data;
      if (idToken === null) throw new Error('Google returned no ID token');
      const profile = { googleId: user.id, name: user.name ?? user.email, email: user.email };
      return { status: 'success', idToken, profile };
    },

    async signOut() {
      configureOnce();
      await GoogleSignin.signOut();
    },
  };
}

export function googleIdentity(): GoogleIdentity {
  const webClientId = readWebClientId();
  const mode = googleIdentityMode(process.env.EXPO_PUBLIC_FIREBASE_EMULATOR, webClientId);
  if (mode === 'fake') return fakeIdentity;
  if (mode === 'google' && webClientId) return nativeIdentity(webClientId);
  return notConfiguredIdentity;
}
