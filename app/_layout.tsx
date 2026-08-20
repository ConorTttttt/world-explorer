import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StyleSheet, View } from 'react-native';
import { useFonts } from 'expo-font';
import {
  PlusJakartaSans_600SemiBold, PlusJakartaSans_700Bold,
} from '@expo-google-fonts/plus-jakarta-sans';
import {
  Inter_400Regular, Inter_500Medium, Inter_700Bold,
} from '@expo-google-fonts/inter';
import { ThemeProvider, useTheme } from '../hooks/useTheme';

export default function RootLayout() {
  return (
    <ThemeProvider>
      <RootLayoutInner />
    </ThemeProvider>
  );
}

function RootLayoutInner() {
  const { colors, mode } = useTheme();

  // The family names in theme.ts only resolve once these are registered.
  // Referencing an unregistered family is a hard crash on iOS, so nothing that
  // uses them renders until loading settles. `error` is treated as settled too:
  // a font that failed to download should degrade to the system face, not leave
  // the app on a blank screen forever.
  const [fontsLoaded, fontError] = useFonts({
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
    Inter_400Regular,
    Inter_500Medium,
    Inter_700Bold,
  });

  if (!fontsLoaded && !fontError) {
    return <View style={[styles.root, { backgroundColor: colors.bg }]} />;
  }

  return (
    <GestureHandlerRootView style={[styles.root, { backgroundColor: colors.bg }]}>
      {/* Explicit provider so safe-area insets are available to layouts that
          render above a navigator's own internal one — the tab bar needs the
          bottom inset to clear Android's gesture pill / nav buttons. */}
      <SafeAreaProvider>
        <StatusBar style={mode === 'light' ? 'dark' : 'light'} backgroundColor={colors.bg} />
        <Stack
          screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }}
        >
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        </Stack>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});
