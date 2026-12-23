import { useNetInfo } from '@react-native-community/netinfo';
import { Pressable, StyleSheet, View } from 'react-native';

import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { type SyncState, useAppStore } from '@/state/store';

import { Text } from './ui';

export interface SyncMessageInput extends SyncState {
  online: boolean;
}

/** One short sentence about unsynced changes, or null when everything is saved. */
export function syncMessage({ pending, failed, syncing, online, last }: SyncMessageInput): string | null {
  const changes = (n: number) => `${n} ${n === 1 ? 'change' : 'changes'}`;
  if (failed > 0) return `${changes(failed)} couldn't sync. Tap to retry.`;
  if (pending === 0) return null;
  if (!online) return `Offline. ${changes(pending)} will sync when you're back online.`;
  if (last?.skipped === 'low-power') return `Low power mode. ${changes(pending)} waiting to sync.`;
  if (syncing) return `Syncing ${changes(pending)}…`;
  return `${changes(pending)} waiting to sync. Tap to retry.`;
}

export function SyncStatusView(props: SyncMessageInput & { onPress: () => void }) {
  const theme = useTheme();
  const message = syncMessage(props);
  if (!message) return null;
  const isError = props.failed > 0;
  return (
    <Pressable
      onPress={props.onPress}
      accessibilityRole="button"
      accessibilityLabel={message}
      style={[styles.bar, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <View style={[styles.dot, { backgroundColor: isError ? theme.danger : theme.warning }]} />
      <Text variant="caption" style={styles.text}>
        {message}
      </Text>
    </Pressable>
  );
}

export function SyncStatus() {
  const sync = useAppStore((s) => s.sync);
  const syncNow = useAppStore((s) => s.syncNow);
  const { isConnected } = useNetInfo();
  return <SyncStatusView {...sync} online={isConnected !== false} onPress={() => void syncNow({ force: true })} />;
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    marginHorizontal: Spacing.md,
    marginBottom: Spacing.sm,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderRadius: Radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  dot: { width: 8, height: 8, borderRadius: 4 },
  text: { flex: 1 },
});
