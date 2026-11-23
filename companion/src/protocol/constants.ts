/* Wire constants for the bozo BLE link. These MUST stay in lockstep
 * with the firmware side; the numbers here are not free parameters, they are
 * mirrors of `src/model/event.h`. See docs/project_notes/ble_companion.md. */

/* Custom 128-bit UUIDs - generated once, never regenerate them: a paired device
 * finds the service by UUID, so changing these orphans every paired board. */
export const SERVICE_UUID = '3814cb82-fa8f-4170-afa2-047718185ff7';

export const CHAR_WINDOW = '49bd6dc9-afc5-4d50-a195-79aee2246308'; // write   phone -> device
export const CHAR_REQUEST = 'e2705e58-d9ed-4f68-b51a-689951e41ad0'; // notify  device -> phone
export const CHAR_STATUS = 'b7054d4c-bb3b-4e06-9f10-0c23eb3655fc'; // notify  device -> phone
export const CHAR_CONFIG = 'a3e08259-ba7e-48a5-a941-2fb3913f4697'; // write   phone -> device
export const CHAR_NOTE_UP = 'c4f19a10-7b2e-46b9-8f41-91d3a8e41006'; // notify  device -> phone
export const CHAR_NOTE_DOWN = 'c4f19a11-7b2e-46b9-8f41-91d3a8e41007'; // write   phone -> device

/* Device -> phone: the signatures of the days it already holds, so the phone can
 * send only what actually changed. This is the payoff of mirroring the firmware's
 * hash: on a link whose entire justification is radio time, the cheapest sync is
 * the one that transmits nothing. */
export const CHAR_DIGEST = '8ad47edb-2960-408a-bbfc-e1c2b8573d37'; // notify device -> phone

/* Mirrors model::MAX_EVENTS_PER_DAY and model::TITLE_MAX. The phone truncates to
 * these so the firmware never has to: an over-long title would otherwise be
 * silently clipped on-device AFTER the signature was computed, and the two sides
 * would disagree forever about whether a day had changed. */
export const MAX_EVENTS_PER_DAY = 32;
export const TITLE_MAX = 40; // includes the NUL the firmware needs
export const TITLE_BYTES = TITLE_MAX - 1; // 39 usable UTF-8 bytes

/* Calendar slots. The device is a two-calendar device - it has a Source nav axis
 * that cycles between them - so every message about days carries WHICH calendar
 * it is about. CONFIG names them; WINDOW / DIGEST / REQUEST are per-slot. */
export const SLOT_NAME_BYTES = 15;
export const MAX_SLOTS = 2;

/* This phone's own name, sent once per session in CONFIG so a closed pairing
 * toggle can still say whose phone it belongs to. Generous relative to
 * SLOT_NAME_BYTES because a phone's
 * name ("Pixel 7 Pro") tends to run longer than a calendar slot's; the
 * on-device statusbar flag is what actually clips display width, not this. */
export const PHONE_NAME_BYTES = 23;

/* How many consecutive days one slot holds, and the byte ceiling on the encoded
 * form of them.
 *
 * SEVEN, not a fortnight, and the reason is the firmware's NVS partition rather
 * than the radio: huge_app.csv gives the whole device 20KB of NVS, shared with the
 * power ledger and the BLE bond keys, and the device persists each slot's window
 * so it can page with its radio off after a deep sleep. Two ~2KB blobs fit that
 * with room to rewrite; two 20KB worst-case blobs do not fit at all. Seven days is
 * today +/-3, which is far past what a panel showing ONE day at a time is paged
 * across between syncs.
 *
 * MAX_WINDOW_BYTES is a hard mirror of the firmware's static per-slot store. The
 * phone trims a span to fit rather than letting the device reject it, because a
 * rejected window is a day that stays stale with no way to say so. */
export const MAX_DAYS_PER_WINDOW = 7;
export const MAX_WINDOW_BYTES = 2048;

/* BLE 5.0 on the C6 negotiates a 247-byte ATT MTU; 3 bytes go to the ATT write
 * header. We keep the frame at 244 and the payload at 240 so the payload stays
 * 4-byte aligned for the C6's word-addressed reads. */
export const ATT_MTU = 247;
export const FRAME_MAX = 244;
export const FRAME_HEADER = 4;
export const FRAME_PAYLOAD_MAX = 240;

/* Frame flags. */
export const FLAG_FIRST = 0x01;
export const FLAG_LAST = 0x02;

/* A const object rather than a TS `enum`: enums emit runtime code, which both
 * Node's strip-only type stripping and Expo's Babel transform refuse. */
export const Opcode = {
  Window: 0x01,
  Request: 0x02,
  Status: 0x03,
  Config: 0x04,
  Digest: 0x05,
  NoteUp: 0x06,
  NoteDown: 0x07,
} as const;
export type Opcode = (typeof Opcode)[keyof typeof Opcode];

/* Bump when a message layout changes. The firmware rejects a version it does not
 * know rather than mis-parsing it, so an app update can never brick a board. */
export const PROTOCOL_VERSION = 1;

/* STATUS: the original 10-byte message, the 15-byte one with its appended
 * board-state tail, and the current 16-byte one that adds the firmware patch
 * digit. Mirrors kStatusHeadBytes / kStatusTailBytes / kStatusBytes in
 * ble_wire.h: every addition was an append with no version bump, so a reader may
 * only assume the fields its own length covers. */
export const STATUS_HEAD_BYTES = 10;
export const STATUS_TAIL_BYTES = 15;
export const STATUS_BYTES = 16;

/* Sentinel start time for an all-day event. The firmware model has no all-day
 * concept (model::CalendarEvent is start_min + title), so the phone flattens
 * all-day events to 00:00 and they sort first. Documented deliberately: adding a
 * real all-day flag is a version-2 change on BOTH sides, not a phone-only one. */
export const ALL_DAY_START_MIN = 0;
