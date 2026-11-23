import { Stack } from 'expo-router';
import { useColorScheme } from 'nativewind';

import { NAV } from '~/lib/nav-colors';

/* A stack inside the Settings tab, so the detail screens push over the hub with
 * the tab bar still there and Android back popping one level rather than leaving
 * Settings. Headers are hidden: `Screen`'s title is the only title, and its `back`
 * row is the way back (see components/screen.tsx). */
export default function SettingsLayout() {
  const { colorScheme: scheme } = useColorScheme();
  const c = scheme === 'dark' ? NAV.dark : NAV.light;

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        // The native stack's own card would flash white between screens in dark mode.
        contentStyle: { backgroundColor: c.bg },
      }}
    />
  );
}
