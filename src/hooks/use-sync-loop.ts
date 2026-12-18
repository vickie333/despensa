import NetInfo from '@react-native-community/netinfo';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { useAppStore } from '@/state/store';

const INTERVAL_MS = 30_000;

/** Flushes the outbox when the app opens, returns to foreground, reconnects, and every 30 s. */
export function useSyncLoop(enabled: boolean) {
  const syncNow = useAppStore((s) => s.syncNow);

  useEffect(() => {
    if (!enabled) return;
    void syncNow();

    let wasConnected = true;
    const unsubscribeNet = NetInfo.addEventListener((state) => {
      const connected = state.isConnected === true;
      if (connected && !wasConnected) void syncNow();
      wasConnected = connected;
    });
    const appState = AppState.addEventListener('change', (status) => {
      if (status === 'active') void syncNow();
    });
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') void syncNow();
    }, INTERVAL_MS);

    return () => {
      unsubscribeNet();
      appState.remove();
      clearInterval(timer);
    };
  }, [enabled, syncNow]);
}
