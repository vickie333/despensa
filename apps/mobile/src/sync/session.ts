import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';

import type { Session } from './types';

const ACCESS_KEY = 'session.accessToken';
const REFRESH_KEY = 'session.refreshToken';
const ACCESS_TTL_MS = 15 * 60_000;

/**
 * Tokens live in the Keychain (iOS) / Keystore-backed storage (Android),
 * never in AsyncStorage or SQLite, which are plain files on disk.
 */
const options: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

/** Demo access token: "demo.<expiresAt>.<random>". A real backend would issue a JWT. */
function mintAccessToken(now: number): string {
  return `demo.${now + ACCESS_TTL_MS}.${Crypto.randomUUID()}`;
}

export function isAccessTokenValid(token: string, now = Date.now()): boolean {
  const [prefix, expiresAt] = token.split('.');
  return prefix === 'demo' && Number(expiresAt) > now;
}

export const secureSession: Session = {
  getToken: () => SecureStore.getItemAsync(ACCESS_KEY, options),

  async refresh() {
    const refreshToken = await SecureStore.getItemAsync(REFRESH_KEY, options);
    if (!refreshToken) return null;
    // Here a real app calls POST /auth/refresh with the refresh token.
    const accessToken = mintAccessToken(Date.now());
    await SecureStore.setItemAsync(ACCESS_KEY, accessToken, options);
    return accessToken;
  },
};

/** Creates a demo session the first time the app opens. */
export async function ensureDemoSession(): Promise<void> {
  const refreshToken = await SecureStore.getItemAsync(REFRESH_KEY, options);
  if (refreshToken) return;
  await SecureStore.setItemAsync(REFRESH_KEY, Crypto.randomUUID(), options);
  await SecureStore.setItemAsync(ACCESS_KEY, mintAccessToken(Date.now()), options);
}
