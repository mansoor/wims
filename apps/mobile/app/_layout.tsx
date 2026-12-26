import { APP_NAME, colors, t } from '@wims/core';
import {
  HankenGrotesk_400Regular,
  HankenGrotesk_600SemiBold,
  HankenGrotesk_700Bold,
  HankenGrotesk_800ExtraBold,
  useFonts,
} from '@expo-google-fonts/hanken-grotesk';
import { JetBrainsMono_600SemiBold } from '@expo-google-fonts/jetbrains-mono';
import * as Network from 'expo-network';
import { Stack, useRouter } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { AppState, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { onReminder } from '../src/platform/notify';
import { LockScreen } from '../src/lock';
import { OfflineBar } from '../src/parts';
import { ConflictSheet } from '../src/screens/more';
import { Gate } from '../src/screens/start';
import { app, useApp } from '../src/state';
import { SheetLayer, Toast } from '../src/ui';

void SplashScreen.preventAutoHideAsync();
void app.start();

export default function Root() {
  const [fonts, failed] = useFonts({
    HankenGrotesk_400Regular,
    HankenGrotesk_600SemiBold,
    HankenGrotesk_700Bold,
    HankenGrotesk_800ExtraBold,
    JetBrainsMono_600SemiBold,
  });
  const a = useApp();
  const ready = a.ready && (fonts || !!failed);
  useEffect(() => {
    if (ready) void SplashScreen.hideAsync();
  }, [ready]);
  useSyncing();
  if (!ready) return null;
  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <SheetLayer>
        <View style={{ flex: 1, backgroundColor: colors.background }}>
          <Gate>
            <Stack
              screenOptions={{
                headerShown: false,
                contentStyle: { backgroundColor: colors.background },
                title: t('{app}', { app: APP_NAME }),
              }}
            />
            <Reminders />
            <ConflictSheet />
            <OfflineBar />
          </Gate>
        </View>
      </SheetLayer>
      <LockScreen />
      <Toast toast={a.toast} onGone={dismiss} />
    </SafeAreaProvider>
  );
}
const dismiss = () => {
  app.toast = null;
  app.bump();
};
function Reminders() {
  const router = useRouter();
  useEffect(() => onReminder((url) => router.push(url as never)), [router]);
  return null;
}
/** Syncs when the app opens, when the network changes, and once a minute while it is in front. */ // NET-2, NET-8
function useSyncing() {
  useEffect(() => {
    const timer = setInterval(() => AppState.currentState === 'active' && void app.sync(), 60_000);
    const state = AppState.addEventListener('change', (s) => s === 'active' && app.syncSoon(50));
    let first = true;
    const net = Network.addNetworkStateListener(() => {
      if (first) return void (first = false);
      app.net?.forget();
      app.syncSoon(300);
    });
    return () => {
      clearInterval(timer);
      state.remove();
      net.remove();
    };
  }, []);
}
