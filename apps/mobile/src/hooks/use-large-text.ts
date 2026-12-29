import { useWindowDimensions } from 'react-native';

const LARGE_TEXT_SCALE = 1.5;

/** The text is so large that layouts give it more room. */
export function useLargeText(): boolean {
  return useWindowDimensions().fontScale >= LARGE_TEXT_SCALE;
}

const COLUMNS = 3;
const LARGE_TEXT_COLUMNS = 2;

/** How many tiles or products fit side by side in a grid. */
export function useGridColumns(): number {
  return useLargeText() ? LARGE_TEXT_COLUMNS : COLUMNS;
}
