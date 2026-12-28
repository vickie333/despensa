export type GoogleIdentityMode = 'fake' | 'google' | 'not-configured';

/** The fake identity is only for the Emulator Suite, which accepts unsigned tokens (G5). */
export function googleIdentityMode(
  emulatorFlag: string | undefined,
  webClientId: string | null,
): GoogleIdentityMode {
  if (emulatorFlag === '1') return 'fake';
  return webClientId ? 'google' : 'not-configured';
}
