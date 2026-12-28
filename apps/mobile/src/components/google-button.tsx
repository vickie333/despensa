import { Image } from 'expo-image';
import { ActivityIndicator, Pressable, StyleSheet, Text as RNText } from 'react-native';

import { Fonts, Radius, Spacing } from '@/constants/theme';

/** Google's branding rules fix these colors, in light and dark. */
const GOOGLE_BUTTON_FILL = '#FFFFFF';
const GOOGLE_BUTTON_BORDER = '#747775';
const GOOGLE_BUTTON_LABEL = '#1F1F1F';

const LABEL = 'Continue with Google';

export function GoogleButton({ loading, onPress }: { loading?: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={LABEL}
      accessibilityState={{ disabled: !!loading, busy: !!loading }}
      disabled={loading}
      onPress={onPress}
      style={({ pressed }) => [styles.button, { opacity: pressed ? 0.7 : 1 }]}>
      {loading ? (
        <ActivityIndicator color={GOOGLE_BUTTON_LABEL} />
      ) : (
        <>
          <Image source={require('../../assets/images/google-g.svg')} style={styles.logo} accessible={false} />
          <RNText style={styles.label}>{LABEL}</RNText>
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 56,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: GOOGLE_BUTTON_BORDER,
    backgroundColor: GOOGLE_BUTTON_FILL,
    paddingHorizontal: Spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.md,
  },
  logo: { width: 20, height: 20 },
  label: { fontFamily: Fonts.semibold, fontSize: 16, lineHeight: 24, color: GOOGLE_BUTTON_LABEL, flexShrink: 1 },
});
