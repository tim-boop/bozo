/* The accent presets and the contrast rule that picks their foreground.
 *
 * Pure data so the app and the README tools can share one table. The provider
 * and hooks live in accent.tsx. */

export interface Accent {
  id: string;
  name: string;
  /** `H S% L%` triples, matching the format global.css uses. */
  light: { pop: string; popForeground: string; heat: [string, string, string, string] };
  dark: { pop: string; popForeground: string; heat: [string, string, string, string] };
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

/* Pick whichever of ink/paper actually reads on the pop. The answer differs per
 * hue, so it is a contrast ratio, not a per-preset judgement. */
function readableOn(pop: string): string {
  return contrast(pop, INK) >= contrast(pop, PAPER) ? INK : PAPER;
}

function accent(
  id: string,
  name: string,
  swatch: string,
  light: string,
  dark: string,
  heat: { light: [string, string, string, string]; dark: [string, string, string, string] }
): Accent {
  return {
    id,
    name,
    swatch,
    light: { pop: light, popForeground: readableOn(light), heat: heat.light },
    dark: { pop: dark, popForeground: readableOn(dark), heat: heat.dark },
  };
}

export const ACCENTS: Accent[] = [
  accent('mustard', 'Mustard', '#CC9A14', '42 89% 29%', '40 78% 61%', {
    light: ['41 56% 78%', '40 56% 61%', '41 67% 43%', '42 89% 29%'],
    dark: ['41 54% 20%', '40 63% 34%', '40 63% 47%', '40 78% 61%'],
  }),
  accent('rust', 'Rust', '#CD4A16', '14 78% 45%', '17 82% 57%', {
    light: ['14 78% 82%', '14 78% 70%', '14 78% 58%', '14 78% 45%'],
    dark: ['17 82% 15%', '17 82% 30%', '17 82% 44%', '17 82% 57%'],
  }),
  accent('sage', 'Sage', '#347A5B', '150 40% 34%', '150 45% 52%', {
    light: ['151 40% 78%', '150 40% 62%', '150 40% 48%', '150 40% 34%'],
    dark: ['151 45% 10%', '151 45% 25%', '150 45% 39%', '150 45% 52%'],
  }),
  accent('cobalt', 'Cobalt', '#2154C8', '221 72% 46%', '221 84% 64%', {
    light: ['221 72% 82%', '221 73% 70%', '221 72% 58%', '221 72% 46%'],
    dark: ['221 84% 22%', '221 84% 37%', '221 84% 51%', '221 84% 64%'],
  }),
  accent('magenta', 'Magenta', '#C11F76', '327 72% 44%', '327 78% 60%', {
    light: ['327 72% 82%', '327 73% 70%', '327 72% 58%', '327 72% 44%'],
    dark: ['328 78% 18%', '327 78% 33%', '327 78% 47%', '327 78% 60%'],
  }),
];

export const DEFAULT_ACCENT = ACCENTS[0];

export function accentById(id: string): Accent {
  return ACCENTS.find((a) => a.id === id) ?? DEFAULT_ACCENT;
}
