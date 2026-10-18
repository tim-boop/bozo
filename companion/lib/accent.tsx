import { vars } from 'nativewind';
import * as React from 'react';
import { View } from 'react-native';

/* ---------------------------------------------------------------------------
 * The pop colour, and the machinery that makes it swappable.
 *
 * STYLE.md's rule is that the app has exactly ONE chromatic colour. That is only
 * a liveable rule if the one colour is easy to change, so it lives behind two
 * CSS variables and every component reads it as `pop` / `pop-foreground`.
 *
 * Each accent carries a light AND a dark value, because a mustard that reads
 * correctly on white is too dark on near-black - the same hue needs more
 * lightness once the ground inverts. Never define a pop for one scheme only.
 * ------------------------------------------------------------------------- */

export interface Accent {
  id: string;
  name: string;
  /** `H S% L%` triples, matching the format global.css uses. */
  light: { pop: string; popForeground: string };
  dark: { pop: string; popForeground: string };
  /** A flat hex, only for the swatch that picks it - the app never uses this. */
  swatch: string;
}

export const ACCENTS: Accent[] = [
  {
    id: 'mustard',
    name: 'Mustard',
    light: { pop: '43 74% 46%', popForeground: '0 0% 100%' },
    dark: { pop: '45 89% 56%', popForeground: '0 0% 6%' },
    swatch: '#CC9A14',
  },
  {
    id: 'rust',
    name: 'Rust',
    light: { pop: '14 78% 45%', popForeground: '0 0% 100%' },
    dark: { pop: '17 82% 57%', popForeground: '0 0% 6%' },
    swatch: '#CD4A16',
  },
  {
    id: 'sage',
    name: 'Sage',
    light: { pop: '150 40% 34%', popForeground: '0 0% 100%' },
    dark: { pop: '150 45% 52%', popForeground: '0 0% 6%' },
    swatch: '#347A5B',
  },
  {
    id: 'cobalt',
    name: 'Cobalt',
    light: { pop: '221 72% 46%', popForeground: '0 0% 100%' },
    dark: { pop: '221 84% 64%', popForeground: '0 0% 6%' },
    swatch: '#2154C8',
  },
  {
    id: 'magenta',
    name: 'Magenta',
    light: { pop: '327 72% 44%', popForeground: '0 0% 100%' },
    dark: { pop: '327 78% 60%', popForeground: '0 0% 6%' },
    swatch: '#C11F76',
  },
];

export const DEFAULT_ACCENT = ACCENTS[0];

interface AccentContext {
  accent: Accent;
  setAccent: (a: Accent) => void;
}

const Ctx = React.createContext<AccentContext>({
  accent: DEFAULT_ACCENT,
  setAccent: () => {},
});

export const useAccent = () => React.useContext(Ctx);

/* Applies the chosen accent as CSS variables over the whole subtree. NativeWind's
 * `vars()` is what makes a token swap possible at runtime in React Native - there
 * is no stylesheet to re-serve, so the variables ride on a View's style. */
export function accentById(id: string): Accent {
  return ACCENTS.find((a) => a.id === id) ?? DEFAULT_ACCENT;
}

/* Controlled when `accentId`/`onAccentChange` are supplied, which is how the choice
 * survives a relaunch: the id lives in the settings document with everything else
 * (src/store/settings.ts) rather than in a second storage key here. Uncontrolled
 * otherwise, so this file stays usable on its own. */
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
    [onAccentChange],
  );
  const scheme = isDark ? accent.dark : accent.light;

  return (
    <Ctx.Provider value={{ accent, setAccent }}>
      <View
        style={vars({ '--pop': scheme.pop, '--pop-foreground': scheme.popForeground })}
        className="flex-1 bg-background">
        {children}
      </View>
    </Ctx.Provider>
  );
}
