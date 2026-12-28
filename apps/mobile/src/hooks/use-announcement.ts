import { useEffect } from 'react';
import { AccessibilityInfo } from 'react-native';

/** Reads `message` aloud when it appears or changes: the `alert` role alone does not. */
export function useAnnouncement(message: string): void {
  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(message);
  }, [message]);
}
