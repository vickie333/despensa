import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { SQLiteProvider, useSQLiteContext } from 'expo-sqlite';
import { type ReactNode, useEffect } from 'react';
import { useColorScheme } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { Fonts } from '@/constants/theme';
import { DATABASE_NAME, migrate } from '@/data/database';
import { useSyncLoop } from '@/hooks/use-sync-loop';
import { useTheme } from '@/hooks/use-theme';
import { useAppStore } from '@/state/store';
import { ensureDemoSession } from '@/sync/session';

void SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const scheme = useColorScheme();
  const theme = useTheme();
  const navigationTheme = scheme === 'dark' ? DarkTheme : DefaultTheme;
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <ThemeProvider
        value={{
          ...navigationTheme,
          colors: {
            ...navigationTheme.colors,
            primary: theme.accentText,
            background: theme.background,
            card: theme.background,
            text: theme.text,
            border: theme.border,
          },
        }}>
        <SQLiteProvider databaseName={DATABASE_NAME} onInit={migrate}>
          <Bootstrap>
            <AppStack />
          </Bootstrap>
        </SQLiteProvider>
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}

/** Loads local data into the store, then hides the splash screen. */
function Bootstrap({ children }: { children: ReactNode }) {
  const db = useSQLiteContext();
  const init = useAppStore((s) => s.init);
  const ready = useAppStore((s) => s.ready);
  useSyncLoop(ready);

  useEffect(() => {
    ensureDemoSession()
      .catch(() => undefined) // Without a session the app still works offline.
      .then(() => init(db))
      .finally(() => void SplashScreen.hideAsync());
  }, [db, init]);

  return ready ? children : null;
}

function AppStack() {
  const theme = useTheme();
  return (
    <Stack
      screenOptions={{
        headerTintColor: theme.accentText,
        headerTitleStyle: { color: theme.text, fontFamily: Fonts.semibold },
        headerShadowVisible: false,
        headerStyle: { backgroundColor: theme.background },
        contentStyle: { backgroundColor: theme.background },
      }}>
      <Stack.Screen name="(tabs)" options={{ headerShown: false, title: 'Pantry' }} />
      <Stack.Screen name="item/[id]" options={{ title: 'Item' }} />
      <Stack.Screen name="add" options={{ title: 'Add to pantry', presentation: 'modal' }} />
    </Stack>
  );
}
