import '../global.css';
/* Side-effect import: registers the headless task BleLinkService starts. Must run
 * at bundle evaluation - a START_STICKY restart loads JS from cold and asks for the
 * task immediately. */
import '~/src/ble/link-task';

import { SplashOverlay } from '~/components/splash';
import { AccentProvider, useAccent } from '~/lib/accent';
import { NAV } from '~/lib/nav-colors';
import { DeviceProvider, useDevice } from '~/src/state/device';
import {
  JetBrainsMono_400Regular,
  JetBrainsMono_500Medium,
  JetBrainsMono_700Bold,
  useFonts,
} from '@expo-google-fonts/jetbrains-mono';
import { Tabs } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { CalendarDays, Palette, Radio, Layers } from 'lucide-react-native';
import { colorScheme, useColorScheme } from 'nativewind';
import { PortalHost } from '@rn-primitives/portal';
import * as React from 'react';
import { View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';

/* Dark is the default here, not light. The device is a white panel; the app is
 * its inverse, and a mustard pop is at its best on near-black. */
colorScheme.set('dark');

// The native splash shows the same plain mark; hold it until the font is in,
// or the handoff would flash the word in system sans.
SplashScreen.preventAutoHideAsync().catch(() => {});

export default function RootLayout() {
  const [loaded, fontError] = useFonts({
    JetBrainsMono_400Regular,
    JetBrainsMono_500Medium,
    JetBrainsMono_700Bold,
  });
  // A font that failed to load still gets an app (in the platform sans) rather
  // than a splash screen that never lifts.
  const ready = loaded || !!fontError;
  const [splashDone, setSplashDone] = React.useState(false);
  const finishSplash = React.useCallback(() => setSplashDone(true), []);

  React.useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch(() => {});
  }, [ready]);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        {/* Settings outside the accent provider, because the accent IS a setting. */}
        <DeviceProvider>
          {/* The shell holds off until the font is ready: a flash of system sans
              is the most visible break in a type-led design. */}
          {ready ? <Shell /> : <View className="flex-1 bg-background" />}
        </DeviceProvider>
        {/* Mount point for every Portal-based primitive - AlertDialog, DropdownMenu,
            Select. Without this the trigger's open state still flips, but nothing
            renders: the tap looks like it did nothing. Last child so it paints
            above everything else. */}
        <PortalHost />
        {/* Cold-start splash. Mounts once with the process - backgrounding the
            app never brings it back - and hands off from the native splash. */}
        {!splashDone && <SplashOverlay ready={ready} onFinish={finishSplash} />}
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

function Shell() {
  const { colorScheme: scheme } = useColorScheme();
  const { settings, update } = useDevice();
  const isDark = scheme === 'dark';

  return (
    <AccentProvider
      isDark={isDark}
      accentId={settings.accentId}
      onAccentChange={(accentId) => update({ accentId })}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <TabShell isDark={isDark} />
    </AccentProvider>
  );
}

function TabShell({ isDark }: { isDark: boolean }) {
  const { accent } = useAccent();
  const insets = useSafeAreaInsets();
  const c = isDark ? NAV.dark : NAV.light;

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: c.bg },
        tabBarActiveTintColor: accent.swatch,
        tabBarInactiveTintColor: c.muted,
        tabBarStyle: {
          backgroundColor: c.bg,
          borderTopColor: c.border,
          borderTopWidth: 1,
          elevation: 0,
          // Without the inset the labels sit underneath the gesture bar on a
          // Pixel - the bar is drawn over the tab bar, not above it.
          height: 58 + insets.bottom,
          paddingTop: 6,
          paddingBottom: insets.bottom,
        },
        tabBarLabelStyle: {
          fontFamily: 'JetBrainsMono_500Medium',
          fontSize: 10,
          letterSpacing: 0.6,
          textTransform: 'uppercase',
        },
      }}>
      <Tabs.Screen
        name="index"
        options={{ title: 'Today', tabBarIcon: ({ color }) => <CalendarDays color={color} size={18} /> }}
      />
      <Tabs.Screen
        name="calendars"
        options={{ title: 'Slots', tabBarIcon: ({ color }) => <Layers color={color} size={18} /> }}
      />
      <Tabs.Screen
        name="pair"
        options={{ title: 'Pair', tabBarIcon: ({ color }) => <Radio color={color} size={18} /> }}
      />
      <Tabs.Screen
        name="appearance"
        options={{ title: 'Theme', tabBarIcon: ({ color }) => <Palette color={color} size={18} /> }}
      />
      {/* The OAuth landing route. `href: null` keeps it out of the tab bar - it is a
          destination for the browser, not for a person. Without the route declared
          at all, the redirect lands on "Unmatched Route" and a successful sign-in
          reads as a failure; see app/oauth2redirect.tsx. */}
      <Tabs.Screen name="oauth2redirect" options={{ href: null }} />
    </Tabs>
  );
}
