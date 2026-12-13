/* How to talk about the display's own state, in one place.
 *
 * Three screens ask the same question - Today on its device card, the Settings hub
 * on its Display row, and the Display screen - and the answer has to be the same
 * sentence in all three. It is presentation, not state: src/store/boardstatus.ts
 * holds what the board said, this decides what to call it.
 *
 * The whole point of these three functions is that ASLEEP IS NOT A FAULT. The
 * board is awake for about two minutes after a wake and deep-sleeps for the rest
 * of the hour, so "did not answer" is its ordinary reply, and anything that
 * renders that as Failed / Disconnected / an error string is describing a display
 * that is working perfectly. */

import type { BoardRecord } from '~/src/store/boardstatus';
import type { DeviceStatus } from '~/src/protocol/types';
import { BoardState } from '~/src/protocol/types';
import { activeSlots, type Settings } from '~/src/store/settings';
import { ago } from '~/lib/format';

/* How long a board's own "I am awake" claim is worth believing. It cannot tell us
 * it has gone - the link just drops, which is also what walking out of range looks
 * like - so a STATUS older than one wake window is read as "asleep by now" rather
 * than repeated back as though it were current. */
const AWAKE_TTL_MS = 3 * 60_000;

/** The board's last word about itself, or null once it is too old to repeat. */
export function freshBoard(board: BoardRecord | null): BoardRecord | null {
  if (!board) return null;
  return Date.now() - board.at < AWAKE_TTL_MS ? board : null;
}

/** The badge word. */
export function boardBadge(opts: {
  syncing: boolean;
  board: BoardRecord | null;
  failed: boolean;
  everSeen: boolean;
}): { label: string } {
  const fresh = freshBoard(opts.board);
  if (opts.syncing || fresh?.status.state === BoardState.Syncing) {
    return { label: 'Syncing' };
  }
  if (opts.board?.status.state === BoardState.Sleeping) return { label: 'Asleep' };
  if (opts.failed) return { label: 'Error' };
  if (fresh) return { label: 'Awake' };
  return { label: opts.everSeen ? 'Asleep' : 'Never seen' };
}

/** What it is doing, in its own words where it has any. */
export function boardActivity(
  board: BoardRecord | null,
  lastSyncAt: number | null,
  background: boolean
): string {
  if (board?.status.state === BoardState.Sleeping) {
    const wake = board.status.nextWakeEpoch;
    if (wake && wake * 1000 > Date.now()) return `Asleep until ${clockTime(wake)}`;
    // A passed wake time does not prove it woke; never upgrade a farewell to "awake".
    return 'Asleep';
  }
  if (freshBoard(board)) return 'Awake now';
  return `Synced ${ago(lastSyncAt)}${background ? ', in background' : ''}`;
}

/** True when an enabled slot has at least one calendar to read. */
export function hasCalendars(settings: Settings): boolean {
  return activeSlots(settings).some((slot) => slot.calendarIds.length > 0);
}

/** The latest successful sync either side knows about. The board's lastSyncEpoch
 * survives a failed phone attempt; prefer the newer of the two. A sync with no
 * calendars configured only sets the clock, so it is not a calendar sync. */
export function lastSyncAgo(
  board: BoardRecord | null,
  lastSyncAt: number | null,
  configured = true
): string {
  if (!configured) return 'never';
  const device = board?.status.lastSyncEpoch ? board.status.lastSyncEpoch * 1000 : 0;
  return ago(Math.max(lastSyncAt ?? 0, device) || null);
}

/** The firmware version the board reports, e.g. "1.1.0". A board that predates
 * the patch digit reports two parts rather than a false ".0". */
export function boardFirmware(status: DeviceStatus): string {
  const major = status.fwMajor;
  const minor = status.fwMinor;
  return status.fwPatch === undefined ? `${major}.${minor}` : `${major}.${minor}.${status.fwPatch}`;
}

function clockTime(epochSec: number): string {
  const d = new Date(epochSec * 1000);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
