import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { createDeviceServices } from './src/application/deviceServices';
import type { AppServices } from './src/application/createServices';
import { HarnessScreen } from './src/app/harness/HarnessScreen';

type Startup = { state: 'opening' } | { state: 'failed'; message: string } | { state: 'ready'; services: AppServices };

export default function App() {
  const [startup, setStartup] = useState<Startup>({ state: 'opening' });

  useEffect(() => {
    let active = true;
    void createDeviceServices().then((result) => {
      if (!active) return;
      setStartup(result.ok ? { state: 'ready', services: result.value } : { state: 'failed', message: result.error.message });
    });
    return () => {
      active = false;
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
