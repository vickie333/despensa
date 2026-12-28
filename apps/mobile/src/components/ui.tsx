import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  type PressableProps,
  StyleSheet,
  Text as RNText,
  type TextProps as RNTextProps,
  View,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Fonts, Radius, Spacing, type ThemeColors } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

type Variant = 'title' | 'heading' | 'body' | 'bodyStrong' | 'secondary' | 'caption';

export interface TextProps extends RNTextProps {
  variant?: Variant;
  color?: keyof ThemeColors;
}

/** The only text component: one typeface (Sora, two weights), a few sizes. */
export function Text({ variant = 'body', color, style, ...rest }: TextProps) {
  const theme = useTheme();
  const defaultColor = variant === 'secondary' || variant === 'caption' ? 'textSecondary' : 'text';
  return <RNText style={[{ color: theme[color ?? defaultColor] }, textStyles[variant], style]} {...rest} />;
}

const textStyles = StyleSheet.create({
  title: { fontFamily: Fonts.semibold, fontSize: 28, lineHeight: 36 },
  heading: { fontFamily: Fonts.semibold, fontSize: 18, lineHeight: 26 },
  body: { fontFamily: Fonts.regular, fontSize: 16, lineHeight: 24 },
  bodyStrong: { fontFamily: Fonts.semibold, fontSize: 16, lineHeight: 24 },
  secondary: { fontFamily: Fonts.regular, fontSize: 14, lineHeight: 21 },
  caption: { fontFamily: Fonts.regular, fontSize: 12, lineHeight: 17 },
});

/** Shared look of every text input: geometry and font here, colors from the theme. */
export function useInputStyle() {
  const theme = useTheme();
  return [
    styles.input,
    { backgroundColor: theme.surface, borderColor: theme.controlBorder, color: theme.text },
  ];
}

/** Tab screen container with a large title. */
export function Screen({ title, right, children }: { title: string; right?: ReactNode; children: ReactNode }) {
  const theme = useTheme();
  return (
    <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: theme.background }]}>
      <View style={styles.header}>
        <Text variant="title" accessibilityRole="header">
          {title}
        </Text>
        {right}
      </View>
      {children}
    </SafeAreaView>
  );
}

interface ButtonProps extends Omit<PressableProps, 'style'> {
  label: string;
  kind?: 'primary' | 'secondary' | 'danger' | 'dangerFilled' | 'plain';
  loading?: boolean;
  style?: ViewStyle;
}

export function Button({ label, kind = 'primary', loading, disabled, style, ...rest }: ButtonProps) {
  const theme = useTheme();
  const background = {
    primary: theme.accent,
    secondary: theme.surface,
    danger: theme.surface,
    dangerFilled: theme.danger,
    plain: 'transparent',
  }[kind];
  const borderColor = kind === 'secondary' || kind === 'danger' ? theme.border : 'transparent';
  const color = {
    primary: theme.onAccent,
    secondary: theme.text,
    danger: theme.danger,
    dangerFilled: theme.onDanger,
    plain: theme.accentText,
  }[kind];

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled, busy: !!loading }}
      disabled={disabled || loading}
      hitSlop={kind === 'plain' ? 8 : undefined}
      style={({ pressed }) => [
        kind === 'plain' ? styles.plainButton : styles.button,
        { backgroundColor: background, borderColor, opacity: disabled ? 0.4 : pressed ? 0.7 : 1 },
        style,
      ]}
      {...rest}>
      {loading ? <ActivityIndicator color={color} /> : <RNText style={[styles.buttonLabel, { color }]}>{label}</RNText>}
    </Pressable>
  );
}

export function Separator() {
  const theme = useTheme();
  return <View style={[styles.separator, { backgroundColor: theme.border }]} />;
}

export function EmptyState({ title, body }: { title: string; body: string }) {
  return (
    <View style={styles.empty}>
      <Text variant="heading">{title}</Text>
      <Text variant="secondary" style={styles.emptyBody}>
        {body}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  input: {
    minHeight: 48,
    borderRadius: Radius.md,
    borderWidth: 1,
    paddingHorizontal: Spacing.md,
    fontFamily: Fonts.regular,
    fontSize: 16,
  },
  screen: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.sm,
  },
  button: {
    minHeight: 56,
    borderRadius: Radius.lg,
    borderWidth: 1,
    paddingHorizontal: Spacing.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  plainButton: { paddingVertical: Spacing.xs },
  buttonLabel: { fontFamily: Fonts.semibold, fontSize: 16, lineHeight: 24 },
  separator: { height: StyleSheet.hairlineWidth, marginLeft: Spacing.md },
  empty: { padding: Spacing.xl, alignItems: 'center' },
  emptyBody: { textAlign: 'center', marginTop: Spacing.xs },
});
