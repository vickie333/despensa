export interface Version {
  updatedAt: number;
  lastOpId: string;
}

/**
 * Last write wins, made deterministic: a version replaces the stored one only if it
 * is strictly newer. Equal timestamps are broken by the op id, so every device and
 * the Firestore rules (apps/firebase/firestore.rules, `isNewer`) pick the same winner.
 */
export function isNewerVersion(incoming: Version, stored: Version | null): boolean {
  if (stored === null) return true;
  if (incoming.updatedAt !== stored.updatedAt) return incoming.updatedAt > stored.updatedAt;
  return incoming.lastOpId > stored.lastOpId;
}
