export const Colors = {
  light: {
    text: '#242424',
    textSecondary: '#6A625C',
    background: '#F9F9F9',
    surface: '#FFFFFF',
    border: '#E3E3E3',
    controlBorder: '#8C8C8C', // inputs, unselected chips, unchecked checkbox ring
    brand: '#C67C4E', // non-text accents only (borders, rings, indicators)
    accent: '#A86539', // filled buttons / swipe "Use 1" background
    onAccent: '#FFFFFF',
    accentText: '#9C5C33', // brown text and plain buttons
    accentSoft: '#F9F2ED', // selected chip bg, pressed row, tab indicator
    warning: '#9A5B00',
    danger: '#C2362F',
    onDanger: '#FFFFFF',
    ground: '#F3E4D9', // icon buttons, item and recipe header
    onGround: '#8A4E2A',
    field: '#EFECEA', // inputs and unselected choices
    shelf: '#C67C4E',
    shelfStrong: '#A86539', // the "Use soon" plank
    panel: '#3A2A20', // recipe banner and basket
    onPanel: '#FFFFFF',
    onPanelSecondary: '#E5D3C6',
    panelButton: '#F3E4D9',
    onPanelButton: '#5E3318',
    shelfShadow: 'rgba(70, 38, 18, 0.35)',
  },
  dark: {
    text: '#F2EDE9',
    textSecondary: '#B0A9A4',
    background: '#1C1917',
    surface: '#26211E',
    border: '#3A332E',
    controlBorder: '#857A72',
    brand: '#C67C4E',
    accent: '#D99A70',
    onAccent: '#1C1917',
    accentText: '#D99A70',
    accentSoft: '#3A2A20',
    warning: '#E0A040',
    danger: '#F57A72',
    onDanger: '#1C1917',
    ground: '#3A2A20',
    onGround: '#D99A70',
    field: '#2C2622',
    shelf: '#8A5535',
    shelfStrong: '#C67C4E',
    panel: '#3A2A20',
    onPanel: '#F2EDE9',
    onPanelSecondary: '#D3BFB1',
    panelButton: '#F3E4D9',
    onPanelButton: '#5E3318',
    shelfShadow: 'rgba(0, 0, 0, 0.5)',
  },
} as const;

/** Sora weights embedded through the expo-font config plugin (app.json). Weight comes from the family, never fontWeight. */
export const Fonts = { regular: 'Sora-Regular', semibold: 'Sora-SemiBold' } as const;

export type ThemeColors = { [K in keyof typeof Colors.light]: string };

export const Spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
} as const;

export const Radius = {
  sm: 8,
  md: 12,
  lg: 16,
  /** Buttons, tiles and recipe banners. */
  xl: 18,
  card: 20,
  pill: 999,
} as const;
