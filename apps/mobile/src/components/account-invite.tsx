import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { Pressable, StyleSheet, View } from 'react-native';

import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAppStore } from '@/state/store';

import { Button, Text } from './ui';

export function AccountInviteView({ onSignIn, onDismiss }: { onSignIn: () => void; onDismiss: () => void }) {
  const theme = useTheme();
  return (
    <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <View style={styles.titleRow}>
        <Text variant="bodyStrong" style={styles.title}>
          Use your pantry on another phone
        </Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Dismiss" onPress={onDismiss} style={styles.close}>
          <SymbolView name={{ ios: 'xmark', android: 'close' }} size={18} tintColor={theme.textSecondary} />
        </Pressable>
      </View>
      <Text variant="secondary">Sign in with Google to keep it safe and in sync.</Text>
      <Button kind="plain" label="Sign in" onPress={onSignIn} style={styles.signIn} />
    </View>
  );
}

/** Shown to guests until they close it. */
export function AccountInvite() {
  const isGuest = useAppStore((s) => s.account.state === 'guest');
  const isDismissed = useAppStore((s) => s.account.inviteDismissed);
  const dismissAccountInvite = useAppStore((s) => s.dismissAccountInvite);

  if (!isGuest || isDismissed) return null;
  return <AccountInviteView onSignIn={() => router.push('/account')} onDismiss={() => void dismissAccountInvite()} />;
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: Spacing.md,
    marginBottom: Spacing.sm,
    padding: Spacing.md,
    paddingBottom: Spacing.xs,
    borderWidth: 1,
    borderRadius: Radius.lg,
  },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.sm },
  title: { flex: 1 },
  // The negative margins keep the 44 pt target without pushing the title down.
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginTop: -10, marginRight: -12 },
  signIn: { minHeight: 44, alignSelf: 'flex-start', justifyContent: 'center' },
});
