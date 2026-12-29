import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { Platform, useWindowDimensions } from 'react-native';

interface IconProps {
  name: SymbolViewProps['name'];
  size: number;
  tintColor: SymbolViewProps['tintColor'];
}

/** A symbol that keeps its size whatever the text size of the system. */
export function Icon({ name, size, tintColor }: IconProps) {
  const { fontScale } = useWindowDimensions();
  // On Android the symbol is a font glyph that grows with the text, inside a box that does not.
  const symbolSize = Platform.OS === 'android' ? size / fontScale : size;
  return <SymbolView name={name} size={symbolSize} tintColor={tintColor} style={{ width: size, height: size }} />;
}
