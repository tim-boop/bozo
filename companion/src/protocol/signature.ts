import { TITLE_BYTES } from './constants.ts';
import type { CalEvent } from './types.ts';

/* An EXACT mirror of model::event_list_signature() in src/model/event.h. FNV-1a
 * over the day's count, each start time (3 bytes, little end first), the all-day
 * flag and each title's bytes plus a NUL terminator.
 *
 * Why bother mirroring it on the phone: the device reports the signature it
 * already holds for a day, so the app can skip sending days that have not
 * changed. On a link whose whole purpose is spending as little radio time as
 * possible, not transmitting is the best optimisation available.
 *
 * If you change the firmware's hash you MUST change this in the same commit, or
 * every day looks permanently stale and the device re-syncs forever. */

const FNV_OFFSET = 2166136261;
const FNV_PRIME = 16777619;

export function eventListSignature(events: CalEvent[]): number {
  let h = FNV_OFFSET >>> 0;
  const mix = (b: number) => {
    h = Math.imul(h ^ (b & 0xff), FNV_PRIME) >>> 0;
  };

  mix(events.length);
  for (const ev of events) {
    const sm = ev.startMin;
    mix(sm);
    mix(sm >> 8);
    mix(sm >> 16);
    mix(ev.allDay ? 1 : 0);
    // The firmware hashes the title it actually STORED, i.e. already truncated.
    for (const b of truncateUtf8(ev.title, TITLE_BYTES)) mix(b);
    mix(0); // title terminator, so "ab"+"c" != "a"+"bc"
  }
  return h >>> 0;
}

const encoder = new TextEncoder();

/* Truncate to at most `maxBytes` UTF-8 bytes WITHOUT splitting a codepoint - a
 * half-written multi-byte sequence would render as a replacement glyph on the
 * panel and, worse, hash differently on each side. */
export function truncateUtf8(s: string, maxBytes: number): Uint8Array {
  const full = encoder.encode(s);
  if (full.length <= maxBytes) return full;
  let end = maxBytes;
  // Walk back off any continuation byte (0b10xxxxxx).
  while (end > 0 && (full[end] & 0xc0) === 0x80) end--;
  return full.subarray(0, end);
}
