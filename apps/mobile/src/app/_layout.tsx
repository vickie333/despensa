import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { SQLiteProvider, useSQLiteContext } from 'expo-sqlite';
import { type ReactNode, useCallback, useEffect, useState } from 'react';
import { useColorScheme } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { LoadError } from '@/components/load-error';
import { Fonts } from '@/constants/theme';
import { DATABASE_NAME, migrate } from '@/data/database';
import { useSyncLoop } from '@/hooks/use-sync-loop';
import { useTheme } from '@/hooks/use-theme';
import { useAppStore } from '@/state/store';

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

/** Loads local data into the store and starts sync, then hides the splash screen. */
function Bootstrap({ children }: { children: ReactNode }) {
  const db = useSQLiteContext();
  const init = useAppStore((s) => s.init);
  const ready = useAppStore((s) => s.ready);
  useSyncLoop(ready);

  const [failed, setFailed] = useState(false);

  const load = useCallback(() => {
    // The Firebase session starts in the background: the app works offline without it.
    init(db)
      .then(() => setFailed(false))
      .catch((error) => {
        console.warn('[app] init failed', error);
        setFailed(true);
      })
      .finally(() => void SplashScreen.hideAsync());
  }, [db, init]);

  useEffect(load, [load]);

  if (ready) return children;
  return failed ? <LoadError onRetry={load} /> : null;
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
      <Stack.Screen name="account" options={{ title: 'Account' }} />
      <Stack.Screen name="delete-account" options={{ title: 'Delete account' }} />
    </Stack>
  );
}
