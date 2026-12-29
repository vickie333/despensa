import { NativeTabs } from 'expo-router/native-tabs';
import { DynamicColorIOS, Platform } from 'react-native';

import { Colors, Fonts, type ThemeColors } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/**
 * The iOS 26 tab bar turns into dark or light glass after what is behind it, whatever the app's
 * appearance, and only a dynamic color follows it.
 */
function tabColor(token: keyof ThemeColors, theme: ThemeColors) {
  if (Platform.OS !== 'ios') return theme[token];
  return DynamicColorIOS({ light: Colors.light[token], dark: Colors.dark[token] });
}

export default function TabsLayout() {
  const theme = useTheme();
  const idleColor = tabColor('textSecondary', theme);
  const selectedColor = tabColor('accentText', theme);
  return (
    <NativeTabs
      backgroundColor={theme.surface}
      indicatorColor={theme.accentSoft}
      rippleColor={theme.accentSoft}
      iconColor={{ default: idleColor, selected: selectedColor }}
      labelStyle={{
        default: { fontFamily: Fonts.regular, color: idleColor },
        selected: { fontFamily: Fonts.semibold, color: selectedColor },
      }}>
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Label>Pantry</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="refrigerator" md="kitchen" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="shopping">
        <NativeTabs.Trigger.Label>List</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="checklist" md="checklist" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="recipes">
        <NativeTabs.Trigger.Label>Recipes</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="fork.knife" md="restaurant" />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
