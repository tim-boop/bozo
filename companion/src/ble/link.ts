/* The standing link: stay reachable so the BOARD can ask for days on demand.
 *
 * This is a different shape from sync.ts and deliberately so. sync.ts is one
 * bounded pass, started by the phone, that hangs up when it is done - right for
 * "the user opened the app". This is a listener with no end, started by the
 * foreground service, that exists so pressing a button on the board and paging to a
 * day it does not hold actually produces that day.
 *
 * Why it has to work this way, from the firmware (src/data/ble_source.cpp): the
 * board is the BLE *peripheral*. It cannot push anything to a phone that is not
 * connected - `send_request()` only fires while `ble_connected()`. Page past the
 * window with nobody attached and the want just sits there marked Pending (the
 * SYNC badge) until some phone next connects. So "answer on demand" reduces
 * entirely to "be connected when the board is awake", which is what autoConnect
 * buys: the Android stack completes a standing connect the moment the board
 * advertises after a wake.
 *
 * None of this runs without the foreground service, and not for the reason people
 * assume. RN stops firing setTimeout once the app is backgrounded unless a headless
 * JS task is active (JavaTimerManager.kt: every timer path is gated on
 * `isPaused && !isRunningTasks`). Every deadline below is a setTimeout. See
 * modules/ble-link.
 *
 * And none of it runs on a DEBUG build away from the laptop, because a headless task
 * is JS and a debug APK holds no JS - it fetches the bundle from Metro. The standing
 * link is a release-build feature; see docs/BUILD.md.
 *
 * One standing cost, deliberately not hidden: RN's HeadlessJsTaskService takes an
 * untimed PARTIAL_WAKE_LOCK for as long as the service lives, and it is private to
 * RN, so this file cannot release it. What this file CAN avoid is giving that wake
 * lock something to do - hence waiting on an event below rather than polling. */

import {
  CHAR_CONFIG,
  CHAR_DIGEST,
  CHAR_NOTE_UP,
  CHAR_REQUEST,
  CHAR_STATUS,
  CHAR_WINDOW,
  MAX_DAYS_PER_WINDOW,
  Opcode,
} from '../protocol/constants.ts';
import {
  decodeDigest,
  decodeRequest,
  decodeStatus,
  encodeConfig,
  encodeWindow,
} from '../protocol/codec.ts';
import { Reassembler, toFrames } from '../protocol/framing.ts';
import { planSync } from '../protocol/plan.ts';
import { readWindow } from '../calendar/reader.ts';
import { makeReader } from '../calendar/make-reader.ts';
import { BoardState } from '../protocol/types.ts';
import type { CalDate, DeviceDigest, DeviceStatus } from '../protocol/types.ts';
import { setLinkNotification, stopLinkService } from '../../modules/ble-link';
import { setActiveModelId } from '../notes/asr/registry.ts';
import { BlePlxTransport, bleState, checkLinkPermission } from './adapter.ts';
import { createDeviceNotePuller } from './note-host.ts';
import type { BleTransport } from './transport.ts';
import { saveBoardStatus } from '../store/boardstatus.ts';
import { saveLastSync } from '../store/lastsync.ts';
import { LinkEvent, saveLinkState } from '../store/linkstate.ts';
import { activeSlots, loadSettings, phoneNameForWire, type Settings } from '../store/settings.ts';

const log = (m: string) => console.log(`[link] ${m}`);

/* Record the transition AND log it. Every state this link passes through is
 * invisible by construction - there is no screen when it runs - so the breadcrumb
 * and the log line are the same event, and forgetting one of them is how a link
 * ends up unfalsifiable. */
function mark(event: LinkEvent, detail?: string): void {
  log(detail ? `${event}: ${detail}` : event);
  void saveLinkState(event, detail);
}

/* How long to wait for the board's unprompted digests after connecting. Same
 * bound as sync.ts uses, and for the same reason: a board that only answers for
 * slot 0 must not cost us the rest of the session. */
const DIGEST_MS = 3000;

/* How long a lost link waits before re-arming. autoConnect does the actual
 * waiting - this only avoids hammering the stack if a connect fails outright. */
const REARM_MS = 2000;

/* A backstop on the idle wait, not a poll interval. Requests and disconnects both
 * nudge the waiter awake immediately; this only bounds how long a bug in that
 * wiring could hide, and is long enough to cost nothing. */
const IDLE_TICK_MS = 30_000;

let running = false;
/* The live loop, so a second runLink() awaits it rather than resolving straight
 * away. That distinction is load-bearing: HeadlessJsTaskService calls stopSelf()
 * the moment its task's promise settles, so a task that returned early - which is
 * exactly what an already-running loop used to cause after a quick off/on of the
 * toggle - would stop the service while the old loop carried on connecting. */
let current: Promise<void> | null = null;

/** Wakes the live session out of its idle wait. Null when nothing is attached. */
let nudge: (() => void) | null = null;

/** True while the standing link is armed. The service is the real source of truth. */
export function linkRunning(): boolean {
  return running;
}

function windowStart(now: Date): CalDate {
  const d = new Date(now);
  d.setDate(d.getDate() - 1);
  return { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate() };
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function until(pred: () => boolean, timeoutMs: number, stepMs = 25) {
  const deadline = Date.now() + timeoutMs;
  while (!pred() && Date.now() < deadline) await sleep(stepMs);
  return pred();
}

async function write(
  transport: BleTransport,
  char: string,
  opcode: Opcode,
  message: Uint8Array
): Promise<void> {
  for (const frame of toFrames(opcode, message, transport.frameLimit?.())) {
    await transport.writeFrame(char, frame);
  }
}

/** Runs until stopLink(). Safe to call again - the second caller awaits the first. */
export function runLink(): Promise<void> {
  if (!current) {
    current = loop().finally(() => {
      current = null;
    });
  }
  return current;
}

export function stopLink(): void {
  running = false;
  // Don't make the user wait out an idle backstop for a toggle they just flipped.
  nudge?.();
}

/* Each pass is one connection's lifetime: attach, catch the board up, then sit
 * answering REQUESTs until it sleeps and we start over. */
async function loop(): Promise<void> {
  running = true;
  mark(LinkEvent.Armed);

  /* Set when the loop gives up for a reason that cannot fix itself without the user
   * doing something (no board), as opposed to stopLink(). */
  let standDown = false;

  while (running) {
    try {
      const settings = await loadSettings();
      setActiveModelId(settings.asrModelId);
      if (!settings.deviceId) {
        log('no board paired; standing down');
        standDown = true;
        break;
      }
      /* No activity exists here to show a permission dialog from, so this only
       * checks - and it must come before the state read, which needs
       * BLUETOOTH_CONNECT on Android 31+. Scanning is not this path's business. */
      if (!(await checkLinkPermission())) {
        await sleep(REARM_MS);
        continue;
      }
      if ((await bleState()) !== 'PoweredOn') {
        await sleep(REARM_MS);
        continue;
      }
      await session(settings.deviceId);
    } catch (err) {
      mark(LinkEvent.Failed, err instanceof Error ? err.message : String(err));
    }
    if (running) await sleep(REARM_MS);
  }

  running = false;
  mark(LinkEvent.Stopped);

  /* Stop the SERVICE too, not just this loop. RN is supposed to do it - the task's
   * promise settling should reach onHeadlessJsTaskFinish and stopSelf() - but
   * measured on a physical Android 16 device (bridgeless) it does not: the service stayed
   * `isForeground=true` with its wake lock held after the loop had already stood
   * down. Leaving a foreground service running for a link that has given up is the
   * exact battery cost this feature has to be worth, so it is made explicit here
   * rather than trusted.
   *
   * This also clears the native "enabled" mirror, so a reboot will not restart a
   * link that just gave up. That is the right default and it self-corrects: the
   * effect in src/state/device.tsx sets the flag again the next time the app opens
   * with a board paired and the toggle still on. */
  if (standDown) stopLinkService();
}

/* One connection, start to finish. Returns when the board goes away - which is the
 * expected ending, not an error: it deep-sleeps on its own schedule. */
async function session(deviceId: string): Promise<void> {
  const transport = new BlePlxTransport({ log: (m) => log(m) });
  let live = true;
  let unsubscribe: (() => void) | null = null;
  let offDisconnect: (() => void) | null = null;

  /* Requests arrive whenever the user pages; they are handled off the notification
   * callback (which must not block) by draining this queue. */
  const pending: { slot: number; from: CalDate; dayCount: number }[] = [];
  const digests = new Map<number, DeviceDigest>();
  const rx = new Map<string, Reassembler>();
  /* Set when the board announces its own sleep, so the disconnect that follows is
   * understood as the expected ending rather than a link we lost. */
  let toldUsItWasSleeping = false;

  /* Wake the idle wait below. Set from the notification callback and from the
   * disconnect handler, so a press on the board is answered at once without this
   * loop spinning a timer every 150ms all day to notice it. */
  const wake = () => {
    const w = nudge;
    nudge = null;
    w?.();
  };

  try {
    // autoConnect: waits, without a deadline, for the board's next advertisement.
    await transport.connect(deviceId, { autoConnect: true });

    const notes = createDeviceNotePuller(transport, log);

    offDisconnect = transport.onDisconnected(() => {
      live = false;
      mark(LinkEvent.Disconnected, 'it sleeps on its own schedule');
      /* Only if the board did NOT tell us it was going to sleep. When it did, its
       * farewell STATUS is both more specific and still true, and overwriting it
       * here with "waiting" would throw away the one fact worth showing. */
      if (!toldUsItWasSleeping) {
        setLinkNotification('Waiting for your display', 'It connects when it next wakes.');
      }
      wake();
    });

    unsubscribe = await transport.subscribe((char, value) => {
      if (char === CHAR_NOTE_UP) {
        notes.handleNotification(char, value);
        return;
      }

      let asm = rx.get(char);
      if (!asm) rx.set(char, (asm = new Reassembler()));
      let done;
      try {
        done = asm.push(value);
      } catch (err) {
        log(`dropped a frame on ${char}: ${(err as Error).message}`);
        return;
      }
      if (!done) return;
      try {
        if (char === CHAR_DIGEST) {
          const d = decodeDigest(done.message);
          digests.set(d.slot, d);
        } else if (char === CHAR_REQUEST) {
          const r = decodeRequest(done.message);
          log(`board asked slot ${r.slot} for ${r.dayCount} day(s)`);
          pending.push({ slot: r.slot, from: r.from, dayCount: r.dayCount });
          wake();
        } else if (char === CHAR_STATUS) {
          const st = decodeStatus(done.message);
          if (st.state === BoardState.Sleeping) toldUsItWasSleeping = true;
          noteBoardStatus(st);
        }
      } catch (err) {
        log(`undecodable message on ${char}: ${(err as Error).message}`);
      }
    });

    mark(LinkEvent.Connected);
    await catchUp(transport, digests);

    /* The point of the whole feature: stay here, answering what the board asks
     * for, until it sleeps. */
    while (live && running) {
      const req = pending.shift();
      if (!req) {
        await new Promise<void>((resolve) => {
          nudge = resolve;
          setTimeout(() => {
            if (nudge === resolve) nudge = null;
            resolve();
          }, IDLE_TICK_MS);
        });
        continue;
      }
      await answer(transport, req.slot, req.from, req.dayCount);
    }
  } finally {
    nudge = null;
    offDisconnect?.();
    unsubscribe?.();
    try {
      await transport.disconnect();
    } catch {
      /* already gone */
    }
  }
}

/* The farewell quotes a wake time, and no message follows while the board sleeps.
 * Drop the quoted time when it passes so a stale "until 10:00" cannot outlive it. */
let sleepTimer: ReturnType<typeof setTimeout> | null = null;

function clearSleepTimer(): void {
  if (sleepTimer === null) return;
  clearTimeout(sleepTimer);
  sleepTimer = null;
}

/* Put the board's own account of itself in the ongoing notification.
 *
 * This is the only place the user can see what the display is doing, and it is
 * worth the space precisely because the obvious reading is wrong: the link is
 * DOWN ~99% of the time by design (an hourly wake, a ~10s exchange), so a
 * notification that reported connectedness would say "disconnected" almost
 * always and mean nothing by it.
 *
 * A board on firmware without the state tail leaves `state` undefined; that is
 * reported as a plain connection rather than guessed at. */
function noteBoardStatus(s: DeviceStatus): void {
  log(`status: state=${s.state ?? 'none'} batt=${s.batteryPct}% wake=${s.nextWakeEpoch ?? 0}`);
  /* The app's Today screen reads this back. The link hears from the board far more
   * often than a foreground sync does, so without persisting it the screen's
   * battery reading was older than the notification's - or absent entirely. */
  void saveBoardStatus(s);
  clearSleepTimer();

  const battery = `${s.batteryPct}%${s.charging ? ' charging' : ''}`;
  if (s.state === BoardState.Sleeping) {
    const wake = s.nextWakeEpoch;
    if (wake && wake * 1000 > Date.now()) {
      setLinkNotification(
        `Display asleep until ${clockTime(wake)}`,
        `Battery ${battery}. It wakes on its own, or when you press a button.`
      );
      sleepTimer = setTimeout(
        () => {
          sleepTimer = null;
          setLinkNotification(
            'Display asleep',
            `Battery ${battery}. It wakes on its own, or when you press a button.`
          );
        },
        wake * 1000 - Date.now() + 1000
      );
    } else {
      setLinkNotification(
        'Display asleep',
        `Battery ${battery}. It wakes on its own, or when you press a button.`
      );
    }
    return;
  }
  const what = s.state === BoardState.Interactive ? 'awake' : 'syncing';
  setLinkNotification(`Display ${what}`, `Battery ${battery}.`);
}

/* Local HH:MM for a unix time. Intl would be the tidier answer and is not
 * reliably present in a headless JS task, where there is no UI locale loaded. */
function clockTime(epochSec: number): string {
  const d = new Date(epochSec * 1000);
  const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/* Send whatever the board is missing from the normal window. Same plan/skip logic
 * as a foreground sync - a fortnight with no changes still costs zero bytes. */
async function catchUp(transport: BleTransport, digests: Map<number, DeviceDigest>) {
  const s: Settings = await loadSettings();
  const slots = activeSlots(s);
  const configured = slots.some((slot) => slot.calendarIds.length > 0);
  const reader = makeReader(
    slots.map((x) => x.calendarIds),
    { log }
  );
  const now = new Date();
  const from = windowStart(now);

  /* Config first: it carries the clock, and a board that woke with a cold RTC is
   * showing the wrong day right now. */
  await write(
    transport,
    CHAR_CONFIG,
    Opcode.Config,
    encodeConfig({
      epochUtc: Math.floor(now.getTime() / 1000),
      tzOffsetMin: -now.getTimezoneOffset(),
      slotNames: slots.map((x) => x.name),
      /* The same CONFIG the foreground sync sends. Omitting it is not destructive -
       * the firmware reads an absent name as "keep the stored one" (ble_wire.cpp) -
       * but once the standing link is on it becomes the path that actually runs, so
       * leaving it out meant renaming the phone never reached the board. */
      phoneName: phoneNameForWire(s.phoneName),
    })
  );

  await until(() => digests.size >= slots.length, DIGEST_MS);

  let sent = 0;
  for (let slot = 0; slot < slots.length; slot++) {
    const local = await readWindow(reader, slot, from, MAX_DAYS_PER_WINDOW);
    const plan = planSync(local, digests.get(slot) ?? null);
    if (!plan.window) continue;
    await write(transport, CHAR_WINDOW, Opcode.Window, encodeWindow(plan.window));
    sent += plan.window.days.length;
  }
  mark(LinkEvent.CaughtUp, `sent ${sent} day(s)`);

  if (!configured) return;
  await saveLastSync(
    {
      outcome: sent > 0 ? 'synced' : 'up-to-date',
      daysSent: sent,
      daysSkipped: 0,
      daysRequested: 0,
      slots: [],
      status: null,
    },
    true
  );
}

/* Answer one REQUEST. No digest is consulted - the board asked, so second-guessing
 * it with a staleness check would be how a page lands on an empty day. */
async function answer(
  transport: BleTransport,
  slot: number,
  from: CalDate,
  dayCount: number
): Promise<void> {
  const s = await loadSettings();
  const slots = activeSlots(s);
  const reader = makeReader(
    slots.map((x) => x.calendarIds),
    { log }
  );
  const span = Math.min(dayCount, MAX_DAYS_PER_WINDOW);
  const win = await readWindow(reader, slot, from, span);
  const plan = planSync(win, null);
  if (!plan.window) return;
  await write(transport, CHAR_WINDOW, Opcode.Window, encodeWindow(plan.window));
  mark(LinkEvent.Answered, `slot ${slot}, ${plan.window.days.length} day(s)`);
}
