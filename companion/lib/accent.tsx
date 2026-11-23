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

const INK = '0 0% 6%';
const PAPER = '0 0% 100%';

/* WCAG contrast for two `H S% L%` triples. Lives here because this file is the one
 * place a foreground/background pair is chosen rather than inherited. */
function luminance(t: string): number {
  const [h, s, l] = t.replace(/%/g, '').split(/\s+/).map(Number);
  const k = (n: number) => (n + (h / 360) * 12) % 12;
  const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
  const ch = (n: number) => {
    const c = l / 100 - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * ch(0) + 0.7152 * ch(8) + 0.0722 * ch(4);
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (hi + 0.05) / (lo + 0.05);
}

/* The text on a pop is whichever of ink/paper actually reads on it. Hardcoding
 * paper put white on mustard at 2.5:1 - the badge was the least legible text on
 * the Today screen - and the answer differs per hue, so it is a ratio, not a
 * judgement per preset. */
function readableOn(pop: string): string {
  return contrast(pop, INK) >= contrast(pop, PAPER) ? INK : PAPER;
}

function accent(
  id: string,
  name: string,
  swatch: string,
  light: string,
  dark: string
): Accent {
  return {
    id,
    name,
    swatch,
    light: { pop: light, popForeground: readableOn(light) },
    dark: { pop: dark, popForeground: readableOn(dark) },
  };
}

export const ACCENTS: Accent[] = [
  accent('mustard', 'Mustard', '#CC9A14', '43 74% 46%', '45 89% 56%'),
  accent('rust', 'Rust', '#CD4A16', '14 78% 45%', '17 82% 57%'),
  accent('sage', 'Sage', '#347A5B', '150 40% 34%', '150 45% 52%'),
  accent('cobalt', 'Cobalt', '#2154C8', '221 72% 46%', '221 84% 64%'),
  accent('magenta', 'Magenta', '#C11F76', '327 72% 44%', '327 78% 60%'),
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
