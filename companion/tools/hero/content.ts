/* The README hero's content: the original hero's words, drawn from the same
 * fixtures and accents as the screenshots. Layout belongs in render.mjs. */

import { ACCENTS } from '../../lib/accents.ts';
import { spineLabel } from '../../lib/format.ts';
import type { PanelDay } from '../../components/panel-geometry.ts';
import { EVENTS_BY_SLOT, NOW, SETTINGS, TODAY } from '../screens/fixtures.ts';

export type Finish = 'ink' | 'paper';

export const HERO = {
  label: 'Pocketable e-paper calendar',
  headline: 'One day of events on a 1.54" e-paper panel.',
  body: 'Paged with two buttons, fed over Bluetooth from an Android companion app, asleep the rest of the time.',
  specs: ['2 calendar slots', '~4 days battery', 'local voice notes'],
};

function eventsForToday() {
  const key = `${TODAY.year}-${TODAY.month}-${TODAY.day}`;
  return EVENTS_BY_SLOT[0]?.[key] ?? [];
}

export function buildHero(finish: Finish) {
  const accent = ACCENTS.find((a) => a.id === 'mustard') ?? ACCENTS[0];
  const scheme = finish === 'ink' ? 'dark' : 'light';

  const panel: PanelDay = {
    dateLabel: spineLabel(TODAY),
    events: eventsForToday(),
    nowMin: Math.floor((NOW % 86_400_000) / 60_000),
    modeFlag: 'DAY',
    sourceFlag: SETTINGS.slots[0]?.name ?? 'PERSONAL',
  };

  return {
    finish,
    accent: accent.id,
    swatch: accent[scheme].pop,
    popForeground: accent[scheme].popForeground,
    title: 'bozo — pocketable e-paper calendar',
    wordmarkHeight: 112,
    hatchGap: 18,
    label: HERO.label,
    headline: HERO.headline,
    body: HERO.body,
    specs: HERO.specs,
    panel,
  };
}
