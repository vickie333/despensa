import { NAME_MAX } from '@despensa/shared';

/** Cuts a name to the length `firestore.rules` accepts. */
export const clampName = (name: string): string => name.slice(0, NAME_MAX).trim();
