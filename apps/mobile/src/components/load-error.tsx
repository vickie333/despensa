import { StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, EmptyState } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/** Shown instead of the app when the local data could not be read at startup. */
export function LoadError({ onRetry }: { onRetry: () => void }) {
  const theme = useTheme();
  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]}>
      <EmptyState title="Couldn't open your pantry" body="Something went wrong while reading the data on this phone." />
      <Button label="Try again" onPress={onRetry} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center', padding: Spacing.lg },
});
