/* Colours for the two drawn marks, which react-native-svg takes as fill/stroke
 * props rather than classNames. Web can read the live CSS variables; native
 * cannot, so it uses the navigation mirror of the same tokens. */

import { useColorScheme } from 'nativewind';
import { Platform } from 'react-native';

import { NAV } from './nav-colors';

export function useDrawingColors(): { fg: string; bg: string } {
  const { colorScheme } = useColorScheme();

  if (Platform.OS === 'web') {
    return {
      fg: 'hsl(var(--foreground))',
      bg: 'hsl(var(--background))',
    };
  }

  const c = colorScheme === 'dark' ? NAV.dark : NAV.light;
  return { fg: c.fg, bg: c.bg };
}
