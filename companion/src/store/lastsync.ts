/* The outcome of the most recent sync attempt, whoever ran it.
 *
 * Separate from settings.ts because it is written from a headless background task
 * as well as from the UI, and because it is *state* rather than user intent - a
 * corrupt settings document loses a preference, a corrupt record here loses only
 * the "synced 20 minutes ago" line.
 *
 * It exists at all because a background sync is otherwise invisible: nothing is on
 * screen when it runs, and the in-memory lastSyncAt in device.tsx dies with the
 * process. Without this, the app could sync perfectly all day and still say
 * "Never" every time it was opened. */

import AsyncStorage from '@react-native-async-storage/async-storage';

import type { SyncResult } from '../ble/transport.ts';

export interface SyncRecord {
  /** Unix ms. */
  at: number;
  outcome: SyncResult['outcome'];
  daysSent: number;
  /** True when a background task ran it rather than the user opening the app. */
  background: boolean;
  error?: string;
}

const KEY = 'eink-calendar/lastsync/v1';

export async function loadLastSync(): Promise<SyncRecord | null> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (!raw) return null;
    const r = JSON.parse(raw) as Partial<SyncRecord>;
    if (typeof r.at !== 'number' || typeof r.outcome !== 'string') return null;
    return {
      at: r.at,
      outcome: r.outcome as SyncResult['outcome'],
      daysSent: typeof r.daysSent === 'number' ? r.daysSent : 0,
      background: r.background === true,
      error: typeof r.error === 'string' ? r.error : undefined,
    };
  } catch {
    return null;
  }
}

export async function saveLastSync(
  result: SyncResult,
  background: boolean,
): Promise<void> {
  const record: SyncRecord = {
    at: Date.now(),
    outcome: result.outcome,
    daysSent: result.daysSent + result.daysRequested,
    background,
    error: result.error,
  };
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify(record));
  } catch {
    // Losing the record must never break a sync that actually worked.
  }
}
