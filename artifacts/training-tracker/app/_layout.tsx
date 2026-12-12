import React, { useEffect } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { TrainingProvider } from '@/lib/store';
import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
  useFonts,
} from '@expo-google-fonts/inter';
import { Stack, router } from 'expo-router';
import * as Notifications from 'expo-notifications';
import { isNotificationPlatform, isReminderResponse } from '@/lib/reminders';
import * as SplashScreen from 'expo-splash-screen';

// Prevent the splash screen from auto-hiding before asset loading is complete.
SplashScreen.preventAutoHideAsync();

import { ThemeProvider, DarkTheme, DefaultTheme } from '@react-navigation/native';
import { useColors } from '@/hooks/useColors';

const queryClient = new QueryClient();

/** Tapping a reminder opens the app on the Log screen. */
function useReminderTapNavigation() {
  useEffect(() => {
    if (!isNotificationPlatform) return;
    const openLog = (response: Notifications.NotificationResponse | null) => {
      if (!response || !isReminderResponse(response)) return;
      if (router.canDismiss()) router.dismissAll();
      router.navigate('/');
      void Notifications.clearLastNotificationResponseAsync();
    };
    // Cold start: the app was launched by tapping a reminder.
    void Notifications.getLastNotificationResponseAsync().then(openLog);
    const subscription = Notifications.addNotificationResponseReceivedListener(openLog);
    return () => subscription.remove();
  }, []);
}

function RootLayoutNav() {
  const colors = useColors();
  useReminderTapNavigation();

  const customTheme = colors.isDark ? DarkTheme : DefaultTheme;
  const theme = {
    ...customTheme,
    colors: {
      ...customTheme.colors,
      background: colors.background,
      card: colors.card,
      text: colors.foreground,
      border: colors.border,
      primary: colors.primary,
    },
  };

  return (
    <ThemeProvider value={theme}>
      <Stack screenOptions={{
        headerBackTitle: 'Back',
        headerStyle: { backgroundColor: colors.background },
        headerTintColor: colors.primary,
        contentStyle: { backgroundColor: colors.background },
      }}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen
          name="set/[id]"
          options={{ presentation: 'modal', title: 'Edit set' }}
        />
      </Stack>
    </ThemeProvider>
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
  });

  useEffect(() => {
    if (fontsLoaded || fontError) {
      SplashScreen.hideAsync();
    }
  }, [fontsLoaded, fontError]);

  if (!fontsLoaded && !fontError) return null;

  return (
    <SafeAreaProvider>
      <ErrorBoundary>
        <QueryClientProvider client={queryClient}>
          <TrainingProvider>
            <GestureHandlerRootView>
              <KeyboardProvider>
                <RootLayoutNav />
              </KeyboardProvider>
            </GestureHandlerRootView>
          </TrainingProvider>
        </QueryClientProvider>
      </ErrorBoundary>
    </SafeAreaProvider>
  );
}
