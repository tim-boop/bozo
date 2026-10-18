/* The standing link's last heartbeat, so the app can answer "is it actually
 * running?" with something other than a shrug.
 *
 * Separate from lastsync.ts, which records the outcome of a bounded sync *pass*.
 * This records the link's last transition instead - armed, attached, answered a
 * request, lost the board - because those are different questions: a link can be
 * perfectly healthy and have nothing to sync, and a sync can have succeeded an hour
 * before the link died.
 *
 * It exists because the honest signals available otherwise are both bad. The
 * permanent notification only proves the SERVICE is up, not that the JS inside it is
 * doing anything; and linkServiceRunning() answers for this instant, not for the
 * night just gone. A written heartbeat survives the process, which is the whole
 * point - the interesting failures happen while nobody is looking. */

import AsyncStorage from '@react-native-async-storage/async-storage';

/* `as const` rather than an enum: src/ must stay strippable by Node's type-stripping
 * and Expo's Babel transform, and an enum emits runtime code. See AGENTS.md. */
export const LinkEvent = {
  Armed: 'armed',
  Connected: 'connected',
  CaughtUp: 'caught-up',
  Answered: 'answered',
  Disconnected: 'disconnected',
  Stopped: 'stopped',
  Failed: 'failed',
} as const;

export type LinkEvent = (typeof LinkEvent)[keyof typeof LinkEvent];

export interface LinkRecord {
  /** Unix ms. */
  at: number;
  event: LinkEvent;
  /** Free text for the screen - "slot 0, 3 days". Never parsed. */
  detail?: string;
}

const KEY = 'eink-calendar/linkstate/v1';

export async function loadLinkState(): Promise<LinkRecord | null> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (!raw) return null;
    const r = JSON.parse(raw) as Partial<LinkRecord>;
    if (typeof r.at !== 'number' || typeof r.event !== 'string') return null;
    return {
      at: r.at,
      event: r.event as LinkEvent,
      detail: typeof r.detail === 'string' ? r.detail : undefined,
    };
  } catch {
    return null;
  }
}

export async function saveLinkState(event: LinkEvent, detail?: string): Promise<void> {
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify({ at: Date.now(), event, detail }));
  } catch {
    // Losing the breadcrumb must never break the link that dropped it.
  }
}
