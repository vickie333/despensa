import type { SymbolViewProps } from 'expo-symbols';
import { type ReactNode, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  type PressableProps,
  type StyleProp,
  StyleSheet,
  Text as RNText,
  TextInput,
  type TextInputProps,
  type TextProps as RNTextProps,
  View,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Icon } from '@/components/icon';
import { Fonts, Radius, Spacing, type ThemeColors } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

type Variant = 'title' | 'heading' | 'body' | 'bodyStrong' | 'secondary' | 'caption';

/**
 * Titles and button labels are large already: past this they break words apart and push the
 * content off the screen.
 */
const LARGE_TYPE_MAX_SCALE = 1.6;
/** Keeps a heading smaller than the title of its screen. */
const HEADING_MAX_SCALE = 2;
/** The native header does not grow with the text. */
export const HEADER_MAX_SCALE = 1.2;
/** Product names and their captions stand in narrow columns: past this they break inside a word. */
export const NARROW_COLUMN_MAX_SCALE = 2;

const VARIANT_MAX_SCALES: Partial<Record<Variant, number>> = {
  title: LARGE_TYPE_MAX_SCALE,
  heading: HEADING_MAX_SCALE,
};

export interface TextProps extends RNTextProps {
  variant?: Variant;
  color?: keyof ThemeColors;
}

/** The only text component: one typeface (Sora, two weights), a few sizes. */
export function Text({ variant = 'body', color, style, ...rest }: TextProps) {
  const theme = useTheme();
  const defaultColor = variant === 'secondary' || variant === 'caption' ? 'textSecondary' : 'text';
  return (
    <RNText
      maxFontSizeMultiplier={VARIANT_MAX_SCALES[variant]}
      style={[{ color: theme[color ?? defaultColor] }, textStyles[variant], style]}
      {...rest}
    />
  );
}

const textStyles = StyleSheet.create({
  title: { fontFamily: Fonts.semibold, fontSize: 28, lineHeight: 36 },
  heading: { fontFamily: Fonts.semibold, fontSize: 18, lineHeight: 26 },
  body: { fontFamily: Fonts.regular, fontSize: 16, lineHeight: 24 },
  bodyStrong: { fontFamily: Fonts.semibold, fontSize: 16, lineHeight: 24 },
  secondary: { fontFamily: Fonts.regular, fontSize: 14, lineHeight: 21 },
  caption: { fontFamily: Fonts.regular, fontSize: 12, lineHeight: 17 },
});

/** The smallest target of each platform. */
export const TOUCH_TARGET = Platform.OS === 'android' ? 48 : 44;

interface InputProps extends Omit<TextInputProps, 'style'> {
  /** Drawn inside the field, before the text. */
  icon?: SymbolViewProps['name'];
  hasError?: boolean;
  /** For a short value, like a number between two buttons. */
  centered?: boolean;
  style?: StyleProp<ViewStyle>;
}

/** The only text input: a soft field with a ring while it has the focus. */
export function Input({ icon, hasError, centered, style, onFocus, onBlur, ...rest }: InputProps) {
  const theme = useTheme();
  const [isFocused, setFocused] = useState(false);

  let borderColor = 'transparent';
  if (isFocused) borderColor = theme.accent;
  if (hasError) borderColor = theme.danger;

  return (
    <View style={[styles.field, { backgroundColor: theme.field, borderColor }, style]}>
      {icon && <Icon name={icon} size={18} tintColor={theme.textSecondary} />}
      <TextInput
        placeholderTextColor={theme.textSecondary}
        onFocus={(event) => {
          setFocused(true);
          onFocus?.(event);
        }}
        onBlur={(event) => {
          setFocused(false);
          onBlur?.(event);
        }}
        style={[styles.input, centered && styles.centeredInput, { color: theme.text }]}
        {...rest}
      />
    </View>
  );
}

/** Tab screen container with a large title. */
export function Screen({
  title,
  subtitle,
  right,
  children,
}: {
  title: string;
  subtitle?: string;
  right?: ReactNode;
  children: ReactNode;
}) {
  const theme = useTheme();
  return (
    <SafeAreaView edges={['top']} style={[styles.screen, { backgroundColor: theme.background }]}>
      <View style={styles.header}>
        <View style={styles.headerText}>
          <Text variant="title" accessibilityRole="header">
            {title}
          </Text>
          {subtitle && <Text variant="secondary">{subtitle}</Text>}
        </View>
        {right}
      </View>
      {children}
    </SafeAreaView>
  );
}

interface IconButtonProps extends Omit<PressableProps, 'style' | 'children'> {
  icon: SymbolViewProps['name'];
  accessibilityLabel: string;
  color?: keyof ThemeColors;
  background?: keyof ThemeColors;
}

function pressableOpacity(disabled: boolean, pressed: boolean): number {
  if (disabled) return 0.4;
  if (pressed) return 0.7;
  return 1;
}

/** A round button with only an icon. */
export function IconButton({ icon, color = 'onGround', background = 'ground', disabled, ...rest }: IconButtonProps) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      style={({ pressed }) => [
        styles.iconButton,
        { backgroundColor: theme[background], opacity: pressableOpacity(!!disabled, pressed) },
      ]}
      {...rest}>
      <Icon name={icon} size={22} tintColor={theme[color]} />
    </Pressable>
  );
}

interface ButtonProps extends Omit<PressableProps, 'style'> {
  label: string;
  /** `panel` is for a button on a dark panel. */
  kind?: 'primary' | 'secondary' | 'danger' | 'dangerFilled' | 'plain' | 'panel';
  icon?: SymbolViewProps['name'];
  /** In place of the color of its kind, for a background where that one reads poorly. */
  labelColor?: keyof ThemeColors;
  loading?: boolean;
  maxFontSizeMultiplier?: number;
  style?: StyleProp<ViewStyle>;
}

export function Button(props: ButtonProps) {
  const { label, kind = 'primary', icon, labelColor, loading, disabled, style, ...rest } = props;
  const { maxFontSizeMultiplier = LARGE_TYPE_MAX_SCALE, ...pressableProps } = rest;
  const theme = useTheme();
  const background = {
    primary: theme.accent,
    secondary: theme.ground,
    danger: theme.surface,
    dangerFilled: theme.danger,
    plain: 'transparent',
    panel: theme.panelButton,
  }[kind];
  const borderColor = kind === 'danger' ? theme.border : 'transparent';
  const kindColor = {
    primary: theme.onAccent,
    secondary: theme.onGround,
    danger: theme.danger,
    dangerFilled: theme.onDanger,
    plain: theme.accentText,
    panel: theme.onPanelButton,
  }[kind];
  const color = labelColor ? theme[labelColor] : kindColor;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled, busy: !!loading }}
      disabled={disabled || loading}
      hitSlop={kind === 'plain' ? 12 : undefined}
      style={({ pressed }) => [
        kind === 'plain' ? styles.plainButton : styles.button,
        { backgroundColor: background, borderColor, opacity: pressableOpacity(!!disabled, pressed) },
        style,
      ]}
      {...pressableProps}>
      {loading ? (
        <ActivityIndicator color={color} />
      ) : (
        <View style={styles.buttonContent}>
          {icon && <Icon name={icon} size={18} tintColor={color} />}
          <RNText maxFontSizeMultiplier={maxFontSizeMultiplier} style={[styles.buttonLabel, { color }]}>
            {label}
          </RNText>
        </View>
      )}
    </Pressable>
  );
}

export function Separator() {
  const theme = useTheme();
  return <View style={[styles.separator, { backgroundColor: theme.border }]} />;
}

export function EmptyState({ title, body, children }: { title: string; body?: string; children?: ReactNode }) {
  return (
    <View style={styles.empty}>
      <Text variant="heading" accessibilityRole="header" style={styles.emptyText}>
        {title}
      </Text>
      {body && (
        <Text variant="secondary" style={styles.emptyText}>
          {body}
        </Text>
      )}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    minHeight: 48,
    borderRadius: Radius.lg,
    borderWidth: 2,
    paddingHorizontal: Spacing.md,
  },
  input: { flex: 1, alignSelf: 'stretch', fontFamily: Fonts.regular, fontSize: 16, padding: 0 },
  centeredInput: { textAlign: 'center' },
  screen: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.sm,
  },
  headerText: { flex: 1 },
  iconButton: {
    width: TOUCH_TARGET,
    height: TOUCH_TARGET,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  button: {
    minHeight: 54,
    borderRadius: Radius.xl,
    borderWidth: 1,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  plainButton: { paddingVertical: Spacing.xs },
  buttonContent: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  buttonLabel: {
    fontFamily: Fonts.semibold,
    fontSize: 16,
    lineHeight: 24,
    textAlign: 'center',
    flexShrink: 1,
  },
  separator: { height: StyleSheet.hairlineWidth, marginLeft: Spacing.md },
  empty: { padding: Spacing.xl, alignItems: 'center', gap: Spacing.sm },
  emptyText: { textAlign: 'center' },
});
