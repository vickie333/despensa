export const Colors = {
  light: {
    text: '#111312',
    textSecondary: '#5F6663',
    background: '#FFFFFF',
    surface: '#F4F5F3',
    border: '#E4E7E4',
    accent: '#1F7A4D',
    onAccent: '#FFFFFF',
    warning: '#B26A00',
    danger: '#C2362F',
  },
  dark: {
    text: '#F2F4F2',
    textSecondary: '#A3AAA6',
    background: '#0E100F',
    surface: '#1A1D1B',
    border: '#2A2E2C',
    accent: '#4CC38A',
    onAccent: '#0E100F',
    warning: '#E0A040',
    danger: '#F0645C',
  },
} as const;

export type ThemeColors = { [K in keyof typeof Colors.light]: string };

export const Spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
} as const;

export const Radius = {
  md: 12,
  lg: 16,
} as const;
