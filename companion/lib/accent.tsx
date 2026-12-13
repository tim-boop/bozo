import { vars } from 'nativewind';
import * as React from 'react';
import { View } from 'react-native';

import { DEFAULT_ACCENT, accentById, type Accent } from './accents';

export { ACCENTS, DEFAULT_ACCENT, accentById } from './accents';
export type { Accent } from './accents';

interface AccentContext {
  accent: Accent;
  setAccent: (a: Accent) => void;
}

const Ctx = React.createContext<AccentContext>({
  accent: DEFAULT_ACCENT,
  setAccent: () => {},
});

export const useAccent = () => React.useContext(Ctx);

/* Controlled when `accentId`/`onAccentChange` are supplied, so the id can live in
 * the settings document; uncontrolled otherwise. */
export function AccentProvider({
  children,
  isDark,
  accentId,
  onAccentChange,
}: {
  children: React.ReactNode;
  isDark: boolean;
  accentId?: string;
  onAccentChange?: (id: string) => void;
}) {
  const [local, setLocal] = React.useState<Accent>(DEFAULT_ACCENT);
  const accent = accentId ? accentById(accentId) : local;
  const setAccent = React.useCallback(
    (a: Accent) => {
      setLocal(a);
      onAccentChange?.(a.id);
    },
    [onAccentChange]
  );
  const scheme = isDark ? accent.dark : accent.light;

  return (
    <Ctx.Provider value={{ accent, setAccent }}>
      {/* NativeWind's vars() is the only runtime token swap in RN: the variables
          ride on this View's style. */}
      <View
        style={vars({
          '--pop': scheme.pop,
          '--pop-foreground': scheme.popForeground,
          '--ring': scheme.pop,
          '--heat-1': scheme.heat[0],
          '--heat-2': scheme.heat[1],
          '--heat-3': scheme.heat[2],
          '--heat-4': scheme.heat[3],
        })}
        className="flex-1 bg-background">
        {children}
      </View>
    </Ctx.Provider>
  );
}
