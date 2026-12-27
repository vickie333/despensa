import { getApp } from '@react-native-firebase/app';
import { type Auth, connectAuthEmulator, getAuth } from '@react-native-firebase/auth';
import { connectFirestoreEmulator, type Firestore, initializeFirestore } from '@react-native-firebase/firestore';
import { Platform } from 'react-native';

/** Ports of the Firebase Emulator Suite, as set in apps/firebase/firebase.json. */
const AUTH_EMULATOR_PORT = 9099;
const FIRESTORE_EMULATOR_PORT = 8080;

export interface FirebaseServices {
  auth: Auth;
  firestore: Firestore;
}

let services: FirebaseServices | null = null;

/** The Android emulator reaches the host machine at 10.0.2.2; the iOS simulator shares its localhost. */
function emulatorHost(): string {
  return Platform.OS === 'android' ? '10.0.2.2' : '127.0.0.1';
}

/**
 * Starts Firebase once. Firestore's own offline cache is off: the outbox is the only
 * queue, and SyncEngine owns retries. `initializeFirestore` has to run before any other
 * Firestore call.
 *
 * The app talks to the Emulator Suite only when built with EXPO_PUBLIC_FIREBASE_EMULATOR=1.
 */
export function initFirebase(): FirebaseServices {
  if (services) return services;

  const firestore = initializeFirestore(getApp(), { persistence: false });
  const auth = getAuth(getApp());

  if (process.env.EXPO_PUBLIC_FIREBASE_EMULATOR === '1') {
    const host = emulatorHost();
    connectAuthEmulator(auth, `http://${host}:${AUTH_EMULATOR_PORT}`);
    connectFirestoreEmulator(firestore, host, FIRESTORE_EMULATOR_PORT);
  }

  services = { auth, firestore };
  return services;
}
