import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { createDeviceServices, type DeviceServices } from './src/application/deviceServices';
import { HarnessScreen } from './src/app/harness/HarnessScreen';

type Startup = { state: 'opening' } | { state: 'failed'; message: string } | { state: 'ready'; services: DeviceServices };

export default function App() {
  const [startup, setStartup] = useState<Startup>({ state: 'opening' });

  useEffect(() => {
    let active = true;
    let opened: DeviceServices | undefined;
    void createDeviceServices().then((result) => {
      if (result.ok) opened = result.value;
      if (!active) {
        // Unmounted while opening: nothing will use this handle, so release it now.
        void opened?.close();
        return;
      }
      setStartup(result.ok ? { state: 'ready', services: result.value } : { state: 'failed', message: result.error.message });
    });
    return () => {
      active = false;
      // Fast Refresh remounts App; release the connection so each remount does not leak one.
      void opened?.close();
    };
  }, []);

  return (
    <View style={styles.container}>
      <Text accessibilityRole="header">Personal Finance Tracker</Text>
      {startup.state === 'opening' && <Text>Opening the database…</Text>}
      {startup.state === 'failed' && <Text accessibilityRole="alert">{startup.message}</Text>}
      {startup.state === 'ready' && <HarnessScreen services={startup.services} />}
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
