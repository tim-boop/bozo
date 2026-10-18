/* The last thing the board said about itself.
 *
 * STATUS is the board volunteering battery, firmware, which slot is on the panel
 * and - on current firmware - what it is doing and when it next wakes. It arrives
 * on connect, whoever connected: a foreground sync (src/ble/sync.ts) or the
 * standing link (src/ble/link.ts), and the link is the one that runs most of the
 * time.
 *
 * It needed a store because the link already had this and the app did not. The link
 * writes the board's battery into the ongoing notification and then drops it on the
 * floor, so the Today screen - which can only see the result of a *foreground* sync
 * - showed "-" for the battery of a board the notification was describing
 * accurately three inches further up the same screen. Whoever hears from the board
 * writes it here; the screen reads here.
 *
 * Separate from lastsync.ts on purpose. That records what a sync PASS did, and its
 * outcome is about the app's attempt. This is the board's own account of itself,
 * which stays true long after the attempt that carried it ended. */

import AsyncStorage from '@react-native-async-storage/async-storage';

import type { DeviceStatus } from '../protocol/types.ts';

export interface BoardRecord {
  /** Unix ms, phone clock: when we heard this. */
  at: number;
  status: DeviceStatus;
}

const KEY = 'eink-calendar/boardstatus/v1';

export async function loadBoardStatus(): Promise<BoardRecord | null> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (!raw) return null;
    const r = JSON.parse(raw) as Partial<BoardRecord>;
    if (typeof r.at !== 'number' || !r.status || typeof r.status.batteryPct !== 'number') {
      return null;
    }
    return { at: r.at, status: r.status };
  } catch {
    return null;
  }
}

export async function saveBoardStatus(status: DeviceStatus): Promise<void> {
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify({ at: Date.now(), status }));
  } catch {
    // Losing it costs a stale battery reading, never a sync.
  }
}
