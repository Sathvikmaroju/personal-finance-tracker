import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { createDeviceServices, type DeviceServices } from './src/application/deviceServices';
import { RootNavigator } from './src/app/navigation/RootNavigator';
import { ServicesProvider } from './src/app/ServicesContext';
import { ThemeProvider } from './src/app/theme/ThemeProvider';
import type { Palette } from './src/app/theme/tokens';
import { storageError } from './src/domain/errors';

type Startup =
  | { state: 'opening' }
  | { state: 'failed'; message: string }
  | { state: 'ready'; services: DeviceServices; palette: Palette; dark: boolean; onboarding: boolean };

export default function App() {
  const [startup, setStartup] = useState<Startup>({ state: 'opening' });

  useEffect(() => {
    let active = true;
    let opened: DeviceServices | undefined;
    void (async () => {
      const result = await createDeviceServices();
      if (result.ok) opened = result.value;
      if (!active) {
        // Unmounted while opening: nothing will use this handle, so release it now.
        void opened?.close();
        return;
      }
      if (!result.ok) {
        setStartup({ state: 'failed', message: result.error.message });
        return;
      }
      try {
        // The theme comes from the stored preferences. "Follow system" has no control yet (G-60), so it shows light.
        const prefs = await result.value.preferences.get();
        if (!active) return; // the cleanup below releases the handle
        setStartup({ state: 'ready', services: result.value, palette: prefs.palette, dark: prefs.theme === 'dark', onboarding: !prefs.onboardingDone });
      } catch {
        // The cause is not shown: an error message could echo user data (doc 20 §3).
        void opened?.close();
        opened = undefined;
        if (active) setStartup({ state: 'failed', message: storageError('startup_check_failed').message });
      }
    })();
    return () => {
      active = false;
      // Fast Refresh remounts App; release the connection so each remount does not leak one.
      void opened?.close();
    };
  }, []);

  if (startup.state === 'ready') {
    return (
      <SafeAreaProvider>
        <ThemeProvider palette={startup.palette} theme={startup.dark ? 'dark' : 'light'}>
          <ServicesProvider services={startup.services}>
            <RootNavigator startWithOnboarding={startup.onboarding} />
          </ServicesProvider>
          <StatusBar style={startup.dark ? 'light' : 'dark'} />
        </ThemeProvider>
      </SafeAreaProvider>
    );
  }

  return (
    <View style={styles.container}>
      <Text accessibilityRole="header">Personal Finance Tracker</Text>
      {startup.state === 'opening' && <Text>Opening the database…</Text>}
      {startup.state === 'failed' && <Text accessibilityRole="alert">{startup.message}</Text>}
      <StatusBar style="auto" />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
  },
});
