/* Everything the app has to remember between launches, in one document.
 *
 * One AsyncStorage key rather than a key per field: every read of these is a read of
 * ALL of them (the sync needs the device, the slots and the calendar ids together),
 * and a partial write is the failure mode worth designing against - a slot mapping
 * that saved without its name would send the device a calendar it cannot label. */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

import { MAX_SLOTS, PHONE_NAME_BYTES, SLOT_NAME_BYTES } from '../protocol/constants.ts';
import { isGoogleCalendarId } from '../calendar/ids.ts';

/* What to call this phone when the user hasn't named it.
 *
 * The board's pairing screen shows the stored phone name as its source flag, so an
 * unset name is why a perfectly well-bonded board reads NO DEVICE - the name field
 * was only ever populated by hand, and nobody types into it. Platform.constants
 * carries the device model on Android and needs no new dependency; anything
 * else falls back to the OS name, which still beats showing nothing.
 *
 * A default rather than a pre-filled settings value on purpose: it stays a default,
 * so a user who DOES name their phone keeps that name, and one who clears the field
 * gets this back instead of NO DEVICE. */
export function defaultPhoneName(): string {
  const c = Platform.constants as { Model?: string; Brand?: string } | undefined;
  const model = c?.Model?.trim();
  if (model) return model;
  return Platform.OS === 'ios' ? 'iPhone' : 'Phone';
}

/* Phone name sent in CONFIG: falls back to defaultPhoneName() when unset or blank. */
export function phoneNameForWire(name: string | null | undefined): string {
  const trimmed = name?.trim();
  return trimmed ? trimmed : defaultPhoneName();
}

export interface SlotConfig {
  /** What the panel spine shows. Truncated to SLOT_NAME_BYTES on the wire. */
  name: string;
  /** Signed-in Google calendars this slot merges. Empty means it sends nothing. */
  calendarIds: string[];
  enabled: boolean;
}

export interface Settings {
  /** The board we sync to. Null until the user pairs one. */
  deviceId: string | null;
  deviceName: string | null;
  /** This phone's own name, sent over CONFIG. Null
   *  until the user types one; the device then keeps whatever it last had. */
  phoneName: string | null;
  slots: SlotConfig[];
  accentId: string;
  /** Paper (light) or Ink (dark). Persisted so the chosen finish survives launch. */
  theme: 'light' | 'dark';
  /** Which local ASR model transcribes a pulled note. See notes/asr/registry.ts. */
  asrModelId: string;
  /** Sync on foreground transition. */
  autoSync: boolean;
  /** Run the foreground service so the board can request days on demand. */
  backgroundSync: boolean;
}

const KEY = 'eink-calendar/settings/v1';

export const DEFAULT_SETTINGS: Settings = {
  deviceId: null,
  deviceName: null,
  phoneName: null,
  /* Generic on purpose. "Personal" and "Work" were a guess about someone else's
   * life dressed up as a default - and because a slot's name is what the panel
   * spine shows, a wrong guess is wrong on the glass, not just in a settings
   * screen. A number says only what is true before anyone has said otherwise. */
  slots: [
    { name: 'Slot 1', calendarIds: [], enabled: true },
    { name: 'Slot 2', calendarIds: [], enabled: false },
  ],
  accentId: 'mustard',
  theme: 'dark',
  asrModelId: 'stub',
  autoSync: true,
  backgroundSync: true,
};

export async function loadSettings(): Promise<Settings> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return normalise(JSON.parse(raw));
  } catch {
    // A corrupt document is worth less than a working app. Defaults, and the next
    // save overwrites whatever was unreadable.
    return DEFAULT_SETTINGS;
  }
}

export async function saveSettings(s: Settings): Promise<void> {
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // Nothing useful to do, and losing a setting must never break a sync.
  }
}

/* Force a loaded document into shape. Cheaper than a schema library and it is what
 * makes the version suffix on KEY enough: a document written by an older build is
 * read for the fields it does have, rather than rejected wholesale. */
function normalise(raw: Partial<Settings>): Settings {
  const slots: SlotConfig[] = [];
  for (let i = 0; i < MAX_SLOTS; i++) {
    const s = raw.slots?.[i];
    slots.push({
      name: trimName(s?.name ?? DEFAULT_SETTINGS.slots[i].name),
      calendarIds: Array.isArray(s?.calendarIds) ? s!.calendarIds.filter(isGoogleCalendarId) : [],
      enabled: s?.enabled ?? DEFAULT_SETTINGS.slots[i].enabled,
    });
  }
  return {
    deviceId: typeof raw.deviceId === 'string' ? raw.deviceId : null,
    deviceName: typeof raw.deviceName === 'string' ? raw.deviceName : null,
    phoneName: typeof raw.phoneName === 'string' ? raw.phoneName : null,
    slots,
    accentId: typeof raw.accentId === 'string' ? raw.accentId : DEFAULT_SETTINGS.accentId,
    theme: raw.theme === 'light' ? 'light' : 'dark',
    /* Unknown ids are kept here and fall back to stub in the registry, so a
     * removed model cannot strand an old settings document. */
    asrModelId: typeof raw.asrModelId === 'string' ? raw.asrModelId : DEFAULT_SETTINGS.asrModelId,
    // Not `raw.x ?? true`: a document written while these were switches can hold
    // an explicit false, and there is no longer a switch to undo it with.
    autoSync: true,
    backgroundSync: true,
  };
}

/* Names are cut here, not on the wire, so the user sees the cut while typing rather
 * than discovering it on the panel. Character count, not bytes - the byte-accurate
 * truncation on a codepoint boundary is the codec's job (see signature.ts). */
export function trimName(name: string): string {
  return name.slice(0, SLOT_NAME_BYTES);
}

/** Same reasoning as trimName, sized for the phone-name field instead. */
export function trimPhoneName(name: string): string {
  return name.slice(0, PHONE_NAME_BYTES);
}

/** The slots that will actually be sent, in device-slot order. */
export function activeSlots(s: Settings): SlotConfig[] {
  const last = s.slots.reduce((n, slot, i) => (slot.enabled ? i + 1 : n), 0);
  return s.slots.slice(0, Math.max(1, last));
}
