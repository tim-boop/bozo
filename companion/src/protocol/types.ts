/* The shapes that cross the link. Deliberately mirrors the firmware's pure
 * `model::` layer (src/model/date.h, src/model/event.h) rather than the phone's
 * native calendar types - the adapter in src/calendar converts inward, so the
 * protocol never learns about iOS/Android calendar quirks. */

/** Mirrors model::Date. month is 1-12, day is 1-31. */
export interface CalDate {
  year: number;
  month: number;
  day: number;
}

/** Mirrors model::CalendarEvent. `startMin` is minutes from local midnight. */
export interface CalEvent {
  startMin: number;
  /** True for an all-day event; `startMin` is 0 so it sorts first. */
  allDay: boolean;
  title: string;
}

/** Mirrors model::EventList for one day, plus the fingerprint the device holds. */
export interface CalDay {
  date: CalDate;
  events: CalEvent[];
  /** FNV-1a over the day's rendered content - see signature.ts. */
  signature: number;
}

/** A contiguous run of days for ONE calendar slot - what a WINDOW transfer is.
 *  `slot` is 0-based and indexes the names CONFIG sent, which is also the order
 *  the device's Source axis cycles through. */
export interface DayWindow {
  slot: number;
  from: CalDate;
  days: CalDay[];
}

/** Device -> phone: "I paged somewhere I have no data for, send me these days." */
export interface WindowRequest {
  slot: number;
  from: CalDate;
  dayCount: number;
}

/** Device -> phone: everything the app needs to show a truthful status screen. */
export interface DeviceStatus {
  batteryPct: number;
  onUsb: boolean;
  charging: boolean;
  lowBattery: boolean;
  /** Which calendar slot the device is currently displaying (0-based). */
  calSlot: number;
  /** Unix seconds of the last successful WINDOW write, or 0 if never. */
  lastSyncEpoch: number;
  fwMajor: number;
  fwMinor: number;
  /* Undefined from firmware older than the patch digit (a 15-byte STATUS), which
   * is why it is optional rather than defaulting to 0. */
  fwPatch?: number;
  /* What the board is doing. Undefined from firmware older than the tail that
   * carries it - the fields are appended, so an old board simply sends 10 bytes
   * and these stay absent rather than arriving wrong. */
  state?: BoardState;
  /** Unix seconds of the board's next scheduled wake; 0/undefined when unknown. */
  nextWakeEpoch?: number;
}

/* Mirrors data::BoardState in ../src/data/ble_wire.h - see the note there for why
 * the phone cannot infer any of this for itself. */
export const BoardState = {
  /** Awake for a person: a button woke it, or it just powered on. */
  Interactive: 0,
  /** Awake for the phone: a timer wake, up only long enough to exchange days. */
  Syncing: 1,
  /** About to stop the CPU; nextWakeEpoch says until when. */
  Sleeping: 2,
} as const;

export type BoardState = (typeof BoardState)[keyof typeof BoardState];

/** Phone -> device: clock, timezone offset, slot names, and optional phone name. */
export interface DeviceConfig {
  epochUtc: number;
  tzOffsetMin: number;
  slotNames: string[];
  /** This phone's name, or omitted to send none (an old firmware ignores it
   *  either way; a new one keeps whatever it already has stored). */
  phoneName?: string;
}

/** Device -> phone: what the device already holds for one slot, so the phone can
 *  diff. The device sends one of these per slot, so a two-calendar sync compares
 *  each slot against its own hashes rather than against a merged set. */
export interface DeviceDigest {
  slot: number;
  from: CalDate;
  /** FNV-1a per day, consecutive from `from`. */
  signatures: number[];
}
