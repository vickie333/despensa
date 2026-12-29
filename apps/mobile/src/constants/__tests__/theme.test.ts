import { Colors, Fonts } from '../theme';

const MIN_TEXT_CONTRAST = 4.5;

function channelLuminance(channel: number): number {
  const scaled = channel / 255;
  return scaled <= 0.03928 ? scaled / 12.92 : Math.pow((scaled + 0.055) / 1.055, 2.4);
}

function luminance(hex: string): number {
  const red = parseInt(hex.slice(1, 3), 16);
  const green = parseInt(hex.slice(3, 5), 16);
  const blue = parseInt(hex.slice(5, 7), 16);
  return 0.2126 * channelLuminance(red) + 0.7152 * channelLuminance(green) + 0.0722 * channelLuminance(blue);
}

function contrast(first: string, second: string): number {
  const lighter = Math.max(luminance(first), luminance(second));
  const darker = Math.min(luminance(first), luminance(second));
  return (lighter + 0.05) / (darker + 0.05);
}

// The shelf shadow is translucent and never sits behind text.
type Token = Exclude<keyof typeof Colors.light, 'shelfShadow'>;

// Pairs mirror where each text color is rendered (rows paint accentSoft when pressed).
const TEXT_PAIRS: [Token, Token][] = [
  ['text', 'background'],
  ['text', 'surface'],
  ['text', 'accentSoft'],
  ['textSecondary', 'background'],
  ['textSecondary', 'surface'],
  ['textSecondary', 'accentSoft'],
  ['accentText', 'background'],
  ['accentText', 'surface'],
  ['accentText', 'accentSoft'],
  ['onAccent', 'accent'],
  ['onDanger', 'danger'],
  ['danger', 'background'],
  ['danger', 'surface'],
  ['danger', 'accentSoft'],
  ['warning', 'background'],
  ['warning', 'surface'],
  ['warning', 'accentSoft'],
  ['text', 'ground'],
  ['textSecondary', 'ground'],
  ['onGround', 'ground'],
  ['text', 'field'],
  ['textSecondary', 'field'],
  ['onPanel', 'panel'],
  ['onPanelSecondary', 'panel'],
  ['onPanelButton', 'panelButton'],
];

const MIN_CONTROL_CONTRAST = 3;

const CONTROL_PAIRS: [Token, Token][] = [
  ['controlBorder', 'background'],
  ['controlBorder', 'surface'],
  ['brand', 'surface'],
];

const CONTROL_CASES = (['light', 'dark'] as const).flatMap((scheme) =>
  CONTROL_PAIRS.map(([foreground, background]) => ({ scheme, foreground, background })),
);

const CASES = (['light', 'dark'] as const).flatMap((scheme) =>
  TEXT_PAIRS.map(([foreground, background]) => ({ scheme, foreground, background })),
);

/** Font files are resolved from literal paths, so a missing file fails the test. */
function fontFileExists(name: string): boolean {
  const fontFiles: Record<string, () => unknown> = {
    'Sora-Regular': () => require('../../../assets/fonts/Sora-Regular.ttf'),
    'Sora-SemiBold': () => require('../../../assets/fonts/Sora-SemiBold.ttf'),
  };
  return fontFiles[name] !== undefined && fontFiles[name]() !== undefined;
}

describe('theme', () => {
  it.each(CASES)('meets WCAG AA for every text pair: $scheme $foreground on $background', ({ scheme, foreground, background }) => {
    const ratio = contrast(Colors[scheme][foreground], Colors[scheme][background]);
    expect(ratio).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
  });

  it.each(CONTROL_CASES)('meets 3:1 for control boundaries: $scheme $foreground on $background', ({ scheme, foreground, background }) => {
    const ratio = contrast(Colors[scheme][foreground], Colors[scheme][background]);
    expect(ratio).toBeGreaterThanOrEqual(MIN_CONTROL_CONTRAST);
  });

  it('embeds every font the theme names', () => {
    const appConfig = require('../../../app.json');
    const fontPlugin = appConfig.expo.plugins.find(
      (plugin: unknown) => Array.isArray(plugin) && plugin[0] === 'expo-font',
    );
    const embedded: string[] = fontPlugin[1].fonts;
    for (const name of Object.values(Fonts)) {
      expect(embedded).toContain(`./assets/fonts/${name}.ttf`);
      expect(fontFileExists(name)).toBe(true);
    }
  });
});
