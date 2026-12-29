import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { SessionServices } from './src/application/createServices';
import { createDeviceServices } from './src/application/deviceServices';
import type { RecoveryService } from './src/application/recoveryService';
import { dropToastAfterReload } from './src/app/components/ToastHost';
import { RootNavigator } from './src/app/navigation/RootNavigator';
import { NewerVersionScreen } from './src/app/screens/recovery/NewerVersionScreen';
import { RecoveryScreen } from './src/app/screens/recovery/RecoveryScreen';
import { ServicesProvider } from './src/app/ServicesContext';
import { ThemeProvider } from './src/app/theme/ThemeProvider';
import type { Palette } from './src/app/theme/tokens';
import { storageError } from './src/domain/errors';
import type { Clock } from './src/domain/time';

type Startup =
  | { state: 'opening' }
  | { state: 'failed'; message: string }
  | { state: 'recovery'; recovery: RecoveryService; clock: Clock; checks: readonly string[] }
  | { state: 'newer' }
  | { state: 'ready'; services: SessionServices; palette: Palette; dark: boolean; onboarding: boolean };

export default function App() {
  const [startup, setStartup] = useState<Startup>({ state: 'opening' });
  /** Goes up on each reload: the app starts again on the same database. */
  const [launch, setLaunch] = useState(0);
  /** Settles when the launch before this one has finished opening and has closed. */
  const closing = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    let active = true;
    // One start at a time on the database: this one waits for the one before it.
    const started = closing.current.then(() => (active ? createDeviceServices() : undefined));
    let released: Promise<void> | undefined;
    /** Closes what this launch opens, once, also while it is still opening. */
    const release = () =>
      (released ??= started.then(
        (opened) => opened?.close(),
        () => undefined,
      ));
    void (async () => {
      try {
        const opened = await started;
        if (!active || opened === undefined) return; // the cleanup below releases it
        const { services } = opened;
        if (services === null) {
          const { outcome, recovery, clock } = opened;
          if (outcome.kind === 'recovery') dropToastAfterReload();
          setStartup(
            outcome.kind === 'recovery' ? { state: 'recovery', recovery, clock, checks: outcome.checks } : { state: 'newer' },
          );
          return;
        }
        // The theme comes from the stored preferences. "Follow system" has no control yet (G-60), so it shows light.
        const prefs = await services.preferences.get();
        if (!active) return; // the cleanup below releases the handle
        setStartup({ state: 'ready', services, palette: prefs.palette, dark: prefs.theme === 'dark', onboarding: !prefs.onboardingDone });
      } catch {
        // The cause is not shown: an error message could echo user data (doc 20 §3).
        void release();
        if (!active) return;
        dropToastAfterReload();
        setStartup({ state: 'failed', message: storageError('startup_check_failed').message });
      }
    })();
    return () => {
      active = false;
      // A reload or a Fast Refresh remount: release the connection so that none leaks.
      closing.current = release();
    };
  }, [launch]);

  const reload = useCallback(() => {
    setStartup({ state: 'opening' });
    setLaunch((n) => n + 1);
  }, []);

  if (startup.state === 'ready') {
    return (
      <SafeAreaProvider>
        <ThemeProvider palette={startup.palette} theme={startup.dark ? 'dark' : 'light'}>
          <ServicesProvider services={startup.services} reload={reload}>
            <RootNavigator startWithOnboarding={startup.onboarding} />
          </ServicesProvider>
          <StatusBar style={startup.dark ? 'light' : 'dark'} />
        </ThemeProvider>
      </SafeAreaProvider>
    );
  }

  // Neither has a services tree or stored preferences, so both take the default theme.
  if (startup.state === 'recovery' || startup.state === 'newer') {
    return (
      <SafeAreaProvider>
        <ThemeProvider>
          {startup.state === 'recovery' ? (
            <RecoveryScreen recovery={startup.recovery} checks={startup.checks} clock={startup.clock} onReload={reload} />
          ) : (
            <NewerVersionScreen />
          )}
          <StatusBar style="dark" />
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
