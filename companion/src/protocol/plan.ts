/* Deciding WHAT to send - the only part of the sync that is worth thinking hard
 * about, because everything else is plumbing.
 *
 * The device advertises for a few seconds after each wake and then deep-sleeps
 * regardless (see docs/project_notes/ble_companion.md). So a sync is not "push
 * everything and hope"; it is "in the seconds I have, transmit the smallest set
 * of days that makes the panel correct". The device's digest tells us which days
 * it already holds and what they hashed to, so unchanged days cost zero bytes.
 *
 * Kept pure and free of any BLE import so it is testable without a phone. */

import { MAX_DAYS_PER_WINDOW, MAX_WINDOW_BYTES } from './constants.ts';
import { addDays, windowByteLength } from './codec.ts';
import type { CalDate, DayWindow, DeviceDigest } from './types.ts';

export type PlanReason =
  | 'up-to-date' // device's hashes match ours for every day we have
  | 'changed' // some days differ and are being sent
  | 'no-digest'; // device told us nothing (first pair, or a reflashed board)

export interface SyncPlan {
  /** The contiguous run to write, or null when there is nothing to do. */
  window: DayWindow | null;
  /** Days we held back because the device's hash already matched. */
  skipped: number;
  reason: PlanReason;
}

const key = (d: CalDate) => `${d.year}-${d.month}-${d.day}`;

export function planSync(local: DayWindow, digest: DeviceDigest | null): SyncPlan {
  if (local.days.length === 0) {
    return { window: null, skipped: 0, reason: 'up-to-date' };
  }

  // A digest for a different slot tells us nothing about this one, and trusting it
  // would mark every day clean against another calendar's hashes. Treat it as absent.
  const usable = digest && digest.slot === local.slot ? digest : null;

  if (!usable) {
    const window = fit(local, local.days);
    // Days trimmed off to fit are skipped just as surely as days held back because
    // they matched - the caller's counter must reflect what actually went out.
    return {
      window,
      skipped: local.days.length - (window?.days.length ?? 0),
      reason: 'no-digest',
    };
  }

  const held = new Map<string, number>();
  let cursor = usable.from;
  for (const sig of usable.signatures) {
    held.set(key(cursor), sig >>> 0);
    cursor = addDays(cursor, 1);
  }

  const dirty: number[] = [];
  for (let i = 0; i < local.days.length; i++) {
    const day = local.days[i];
    const theirs = held.get(key(day.date));
    // A day the device has never seen is dirty by definition; so is one whose
    // hash differs. Note we trust local.signature here rather than recomputing:
    // the calendar reader is responsible for setting it, and encodeWindow
    // recomputes it on the wire anyway, so a stale value can only ever cause an
    // unnecessary send, never a missed one.
    if (theirs === undefined || theirs !== (day.signature >>> 0)) dirty.push(i);
  }

  if (dirty.length === 0) {
    return { window: null, skipped: local.days.length, reason: 'up-to-date' };
  }

  /* Send one contiguous span covering every dirty day, even if that drags a few
   * clean days along. WINDOW carries a run of consecutive dates with the date
   * implied by position, so a sparse set would mean several transfers - and on
   * this link a second round-trip costs more radio time than a handful of extra
   * bytes. */
  const first = dirty[0];
  const last = dirty[dirty.length - 1];
  const window = fit(local, local.days.slice(first, last + 1));

  return {
    window,
    skipped: local.days.length - (window?.days.length ?? 0),
    reason: 'changed',
  };
}

/* Trim a span to what the device can actually store: at most MAX_DAYS_PER_WINDOW
 * days AND at most MAX_WINDOW_BYTES encoded.
 *
 * Trimming from the FAR end on purpose. The span starts at the earliest dirty day,
 * which on a window centred near today is the one the panel is most likely to be
 * showing; a day dropped here is simply sent by the next sync, so trimming costs a
 * round-trip rather than correctness. The alternative - letting the device reject
 * an over-long window - costs a day that stays stale with nothing to say so. */
function fit(local: DayWindow, span: DayWindow['days']): DayWindow | null {
  let days = span.slice(0, MAX_DAYS_PER_WINDOW);
  while (days.length > 0) {
    const candidate = { slot: local.slot, from: days[0].date, days };
    if (windowByteLength(candidate) <= MAX_WINDOW_BYTES) return candidate;
    days = days.slice(0, -1);
  }
  // A SINGLE day too big to send. Only reachable with 32 events of maximal titles,
  // which encodeWindow's own cap also refuses; nothing sensible to transmit.
  return null;
}
