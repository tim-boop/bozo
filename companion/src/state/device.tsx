/* One store for the whole app: the settings, the signed-in accounts, what the next
 * sync would send, and the sync itself.
 *
 * A single provider rather than a store per screen because every screen needs the
 * same facts (is a board paired, which accounts can feed it, what did the last sync
 * do) and a sync started on one tab has to be visible on the others. */

import * as React from 'react';
import { AppState, PermissionsAndroid, Platform } from 'react-native';

import {
  BlePlxTransport,
  blePermissionMessage,
  bleState,
  ensureBlePermission,
} from '../ble/adapter.ts';
import {
  linkBatteryOptimised,
  linkServiceRunning,
  requestLinkBatteryExemption,
  startLinkService,
  stopLinkService,
} from '../../modules/ble-link';
import { stopLink } from '../ble/link.ts';
import { createDeviceNotePuller } from '../ble/note-host.ts';
import { runSync } from '../ble/sync.ts';
import { sweepTodoist } from '../integrations/todoist/deliver.ts';
import { setActiveModelId } from '../notes/asr/registry.ts';
import type { FoundDevice, SyncResult } from '../ble/transport.ts';
import { loadBoardStatus, saveBoardStatus, type BoardRecord } from '../store/boardstatus.ts';
import { loadLastSync, saveLastSync } from '../store/lastsync.ts';
import { loadLinkState, type LinkRecord } from '../store/linkstate.ts';
import { catalog, type SlotCalendar } from '../calendar/catalog.ts';
import { makeReader } from '../calendar/make-reader.ts';
import { readWindow } from '../calendar/reader.ts';
import { loadAccounts, patchAccount, type Account } from '../store/accounts.ts';
import { loadGoogleClientId, saveGoogleClientId } from '../store/google-client.ts';
import { loadMicrosoftClientId, saveMicrosoftClientId } from '../store/microsoft-client.ts';
import { GoogleAuthError } from '../calendar/google-api.ts';
import { MicrosoftAuthError } from '../calendar/microsoft-api.ts';
import {
  refreshAccountCalendars as refreshGoogleCalendars,
  signInGoogle,
  signOutGoogle,
  type SignInResult,
} from '../calendar/google-signin.ts';
import {
  refreshAccountCalendars as refreshMicrosoftCalendars,
  signInMicrosoft,
  signOutMicrosoft,
} from '../calendar/microsoft-signin.ts';
import { calendarIdsForAccount } from '../calendar/ids.ts';
import type { Provider } from '../calendar/providers.ts';
import { MAX_DAYS_PER_WINDOW } from '../protocol/constants.ts';
import type { CalDate, DayWindow } from '../protocol/types.ts';
import {
  DEFAULT_SETTINGS,
  activeSlots,
  loadSettings,
  phoneNameForWire,
  saveSettings,
  trimName,
  type Settings,
  type SlotConfig,
} from '../store/settings.ts';

/* What the app can honestly say about the standing link, from three separate
 * sources rather than one optimistic flag: Android's own answer for whether the
 * service exists right now, Android's own answer for whether it is allowed to keep
 * existing, and the link's last written breadcrumb for what it actually did. The
 * permanent notification proves none of these - it only proves a service was
 * started - which is why "is it really running?" had no answer before. */
export interface LinkStatus {
  serviceRunning: boolean;
  batteryOptimised: boolean;
  last: LinkRecord | null;
}

/* How long a foreground auto-sync suppresses the next one. Long enough that
 * closing and reopening the app cannot queue up a burst of radio work, short
 * enough that coming back after a real absence still syncs immediately. */
const AUTO_SYNC_COOLDOWN_MS = 60_000;

/* The link runs in another JS context, so the card learns of a new STATUS by
 * re-reading storage; short enough to track the notification. */
const BOARD_REFRESH_MS = 5_000;

export interface DeviceState {
  ready: boolean;
  settings: Settings;
  update: (patch: Partial<Settings>) => void;
  updateSlot: (index: number, patch: Partial<SlotConfig>) => void;

  /** Every signed-in account's calendars, in one pickable list. */
  calendars: SlotCalendar[];

  /* Accounts signed in to THIS APP through a browser - not to the phone. */
  accounts: Account[];
  accountBusy: boolean;
  signingProvider: Provider | null;
  signIn: (provider: Provider) => Promise<SignInResult>;
  signOut: (account: Account) => Promise<void>;
  refreshAccount: (account: Account) => Promise<void>;
  /** The user's own Google OAuth client id, empty until they set one. */
  googleClientId: string;
  setGoogleClientId: (id: string) => Promise<void>;
  /** The user's own Microsoft Entra Application (client) ID. */
  microsoftClientId: string;
  setMicrosoftClientId: (id: string) => Promise<void>;

  /** What a sync would send right now, one window per active slot. */
  preview: DayWindow[];
  refreshPreview: () => Promise<void>;

  /* The board's own last account of itself - battery, firmware, which slot is on
   * the panel, whether it is asleep. Written by whichever path last heard from it,
   * which is usually the standing link rather than a foreground sync, so it
   * outlives the attempt that carried it. */
  board: BoardRecord | null;

  syncing: boolean;
  lastResult: SyncResult | null;
  lastSyncAt: number | null;
  /** True when the last sync we know of was run by the OS, not by the user. */
  lastSyncBackground: boolean;
  logLines: string[];
  sync: () => Promise<SyncResult | null>;

  pair: (device: FoundDevice) => Promise<void>;
  /** Clears the app's local pairing reference only - it does not touch the
   * phone's OS-level Bluetooth bond or tell the firmware anything (it can't;
   * there is no unbond opcode). "Disconnect" rather than "Forget" because
   * that's the honest scope: nothing on the device changes until you pair
   * again, which a name implying erasure was misleading about. */
  disconnect: () => void;

  /** Re-read on every foreground, since Android can change both halves behind us. */
  linkStatus: LinkStatus;
  refreshLinkStatus: () => Promise<void>;
  requestBatteryExemption: () => void;
}

const Ctx = React.createContext<DeviceState | null>(null);

export function useDevice(): DeviceState {
  const v = React.useContext(Ctx);
  if (!v) throw new Error('useDevice outside DeviceProvider');
  return v;
}

/* The window we maintain on the device: yesterday first, so paging BACK one day is
 * warm too - the single most likely thing a reader does after glancing at today. */
export function windowStart(now = new Date()): CalDate {
  const d = new Date(now);
  d.setDate(d.getDate() - 1);
  return { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate() };
}

export function today(now = new Date()): CalDate {
  return { year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() };
}

export function DeviceProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = React.useState(false);
  const [settings, setSettings] = React.useState<Settings>(DEFAULT_SETTINGS);
  const [accounts, setAccounts] = React.useState<Account[]>([]);
  const [accountBusy, setAccountBusy] = React.useState(false);
  const [signingProvider, setSigningProvider] = React.useState<Provider | null>(null);
  const [googleClientId, setGoogleClientIdState] = React.useState('');
  const [microsoftClientId, setMicrosoftClientIdState] = React.useState('');
  const [preview, setPreview] = React.useState<DayWindow[]>([]);
  const [syncing, setSyncing] = React.useState(false);
  const [lastResult, setLastResult] = React.useState<SyncResult | null>(null);
  const [lastSyncAt, setLastSyncAt] = React.useState<number | null>(null);
  const [lastSyncBackground, setLastSyncBackground] = React.useState(false);
  const [board, setBoard] = React.useState<BoardRecord | null>(null);
  const [logLines, setLogLines] = React.useState<string[]>([]);
  const [linkStatus, setLinkStatus] = React.useState<LinkStatus>({
    serviceRunning: false,
    batteryOptimised: false,
    last: null,
  });

  /* Settings are also held in a ref. sync() is called from event handlers and from
   * an AppState listener that both outlive the render they were created in, and
   * reading state through the closure there is how you send the device the calendar
   * mapping from two edits ago. */
  const settingsRef = React.useRef(settings);
  settingsRef.current = settings;
  const syncingRef = React.useRef(false);
  /* When the foreground listener last STARTED a sync - not when one succeeded, so a
   * board that is asleep costs one attempt per cool-down rather than one per tap. */
  const lastAutoSyncRef = React.useRef(0);
  /* Same reasoning as settingsRef: the sign-out handler and the foreground
   * listener both outlive the render that created them. */
  const accountsRef = React.useRef(accounts);
  accountsRef.current = accounts;

  /* The pickers show one list; it is assembled rather than stored, so a rename of
   * an account relabels every row that came from it with no second write. */
  const calendars = React.useMemo(() => catalog(accounts), [accounts]);

  const write = React.useCallback((next: Settings) => {
    setSettings(next);
    settingsRef.current = next;
    setActiveModelId(next.asrModelId);
    void saveSettings(next);
  }, []);

  const update = React.useCallback(
    (patch: Partial<Settings>) => write({ ...settingsRef.current, ...patch }),
    [write]
  );

  const updateSlot = React.useCallback(
    (index: number, patch: Partial<SlotConfig>) => {
      const slots = settingsRef.current.slots.map((s, i) =>
        i === index ? { ...s, ...patch, name: trimName(patch.name ?? s.name) } : s
      );
      write({ ...settingsRef.current, slots });
    },
    [write]
  );

  const refreshLinkStatus = React.useCallback(async () => {
    setLinkStatus({
      serviceRunning: linkServiceRunning(),
      batteryOptimised: linkBatteryOptimised(),
      last: await loadLinkState(),
    });
  }, []);

  const refreshBoard = React.useCallback(async () => {
    const next = await loadBoardStatus();
    setBoard((prev) => (next && prev && next.at === prev.at ? prev : next));
  }, []);

  const requestBatteryExemption = React.useCallback(() => {
    requestLinkBatteryExemption();
    /* No result to await - the system dialog is another activity, and the answer
     * arrives as a foreground transition. The AppState listener re-reads it. */
  }, []);

  const loadAccountList = React.useCallback(async () => {
    const list = await loadAccounts();
    setAccounts(list);
    accountsRef.current = list;
  }, []);

  /* Newest preview read wins. A slow read started before a slot edit must not
   * land after it and put the old calendar set back on Today. */
  const previewSeq = React.useRef(0);

  const refreshPreview = React.useCallback(async () => {
    const seq = ++previewSeq.current;
    const s = settingsRef.current;
    const slots = activeSlots(s);
    const reader = makeReader(slots.map((x) => x.calendarIds));
    const from = windowStart();
    try {
      const out: DayWindow[] = [];
      for (let i = 0; i < slots.length; i++) {
        out.push(await readWindow(reader, i, from, MAX_DAYS_PER_WINDOW));
      }
      if (seq === previewSeq.current) setPreview(out);
    } catch {
      /* A preview is a courtesy, and this runs during boot with nothing to catch a
       * throw. Keep the last preview rather than clearing it - stale beats blank, and
       * a real sync says what actually happened. */
    }
  }, []);

  /* Only what changes a preview's content: which calendars feed the active slots.
   * Re-reading on a display-name edit would spend a calendar request for nothing. */
  const previewKey = React.useMemo(
    () =>
      activeSlots(settings)
        .map((s) => s.calendarIds.join(','))
        .join('|'),
    [settings]
  );

  /* Editing a slot has to land on Today immediately. The preview used to change
   * only at boot or after a sync, so a removed calendar stayed on the panel until
   * the app was reopened. */
  React.useEffect(() => {
    if (!ready) return;
    void refreshPreview();
  }, [ready, previewKey, refreshPreview]);

  const sync = React.useCallback(async (): Promise<SyncResult | null> => {
    if (syncingRef.current) return null;
    const s = settingsRef.current;

    const lines: string[] = [];
    const log = (m: string) => {
      lines.push(m);
      setLogLines([...lines]);
    };

    syncingRef.current = true;
    setSyncing(true);
    setLogLines([]);
    const transport = new BlePlxTransport({ log });
    const notes = createDeviceNotePuller(transport, log);
    try {
      /* Permission first: on Android 31+ reading the adapter state itself needs
       * BLUETOOTH_CONNECT, so a phone that has never granted it fails here in a way
       * that reads as Bluetooth being broken. */
      const permission = await ensureBlePermission();
      if (permission !== 'granted') throw new Error(blePermissionMessage(permission));
      const state = await bleState();
      if (state !== 'PoweredOn') throw new Error(`Bluetooth is ${state.toLowerCase()}`);
      const slots = activeSlots(s);
      const slotIds = slots.map((x) => x.calendarIds);
      const configured = slotIds.some((ids) => ids.length > 0);
      const now = new Date();
      const result = await runSync({
        transport,
        reader: makeReader(slotIds, { log }),
        from: windowStart(now),
        dayCount: MAX_DAYS_PER_WINDOW,
        slotNames: slots.map((x) => x.name),
        phoneName: phoneNameForWire(s.phoneName),
        nowEpoch: Math.floor(now.getTime() / 1000),
        // getTimezoneOffset() is (UTC - local) in minutes; protocol expects (local - UTC).
        tzOffsetMin: -now.getTimezoneOffset(),
        deviceId: s.deviceId ?? undefined,
        notes,
        log,
      });

      setLastResult(result);
      /* No calendars means CONFIG only set the clock; recording that as a sync
       * would claim days were sent when there was nothing to send. */
      if (configured || result.outcome === 'failed' || result.outcome === 'no-device') {
        void saveLastSync(result, false);
      }
      if (result.status) {
        setBoard({ at: Date.now(), status: result.status });
        void saveBoardStatus(result.status);
      }
      if (configured && (result.outcome === 'synced' || result.outcome === 'up-to-date')) {
        setLastSyncAt(Date.now());
        setLastSyncBackground(false);
        // A successful sync against a scanned board is also how a board gets paired:
        // there is no separate handshake to remember, only an address that worked.
        if (result.deviceId && result.deviceId !== s.deviceId) {
          write({
            ...settingsRef.current,
            deviceId: result.deviceId,
            deviceName: result.deviceName ?? settingsRef.current.deviceName,
          });
        }
      }
      return result;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      log(`sync failed: ${message}`);
      const failed: SyncResult = {
        outcome: 'failed',
        daysSent: 0,
        daysSkipped: 0,
        daysRequested: 0,
        slots: [],
        status: null,
        error: message,
      };
      setLastResult(failed);
      void saveLastSync(failed, false);
      return failed;
    } finally {
      // Belt and braces: runSync releases the link on every path, but a throw before
      // it was even entered (Bluetooth off, no permission) would not have.
      try {
        await transport.disconnect();
      } catch {
        /* nothing left to release */
      }
      syncingRef.current = false;
      setSyncing(false);
      void refreshPreview();
    }
  }, [refreshPreview, write]);

  /* Persist the user's own client id. Trimmed once, here, so a stray paste of a
   * trailing space cannot make an id that works in the browser but not on refresh. */
  const setGoogleClientId = React.useCallback(async (id: string) => {
    const trimmed = id.trim();
    setGoogleClientIdState(trimmed);
    await saveGoogleClientId(trimmed);
  }, []);

  const setMicrosoftClientId = React.useCallback(async (id: string) => {
    const trimmed = id.trim();
    setMicrosoftClientIdState(trimmed);
    await saveMicrosoftClientId(trimmed);
  }, []);

  /* Sign-in runs a browser tab and comes back minutes later; the flag is what
   * stops a second tap opening a second tab over the first. */
  const signIn = React.useCallback(
    async (provider: Provider): Promise<SignInResult> => {
      setAccountBusy(true);
      setSigningProvider(provider);
      try {
        const result = provider === 'microsoft' ? await signInMicrosoft() : await signInGoogle();
        if (result.ok) await loadAccountList();
        return result;
      } finally {
        setSigningProvider(null);
        setAccountBusy(false);
      }
    },
    [loadAccountList]
  );

  /* Signing out prunes the slots too. A slot left pointing at a calendar nothing
   * can read is not merely dead config: readWindow would keep returning its days as
   * empty, and the board would take that for a genuinely empty day. */
  const signOut = React.useCallback(
    async (account: Account) => {
      setAccountBusy(true);
      try {
        const orphaned = new Set(calendarIdsForAccount(account));
        const list =
          account.provider === 'microsoft'
            ? await signOutMicrosoft(account)
            : await signOutGoogle(account);
        setAccounts(list);
        accountsRef.current = list;
        const current = settingsRef.current;
        const slots = current.slots.map((slot) => ({
          ...slot,
          calendarIds: slot.calendarIds.filter((id) => !orphaned.has(id)),
        }));
        write({ ...current, slots });
      } finally {
        setAccountBusy(false);
      }
    },
    [write]
  );

  /* A provider's calendar list changes without telling anyone - a calendar shared
   * with you appears in it. Manual rather than polled: it costs a request, and the
   * only moment it matters is when someone is looking at the picker wondering where
   * a calendar is. */
  const refreshAccount = React.useCallback(async (account: Account) => {
    setAccountBusy(true);
    try {
      const list =
        account.provider === 'microsoft'
          ? await refreshMicrosoftCalendars(account)
          : await refreshGoogleCalendars(account);
      setAccounts(list);
      accountsRef.current = list;
    } catch (err) {
      /* A network failure is weather, not a dead grant. Persisting it as
       * authError made the account ask for a sign-in it did not need. */
      if (!(err instanceof GoogleAuthError) && !(err instanceof MicrosoftAuthError)) return;
      const list = await patchAccount(account.provider, account.id, { authError: err.message });
      setAccounts(list);
      accountsRef.current = list;
    } finally {
      setAccountBusy(false);
    }
  }, []);

  const pair = React.useCallback(
    async (device: FoundDevice) => {
      write({
        ...settingsRef.current,
        deviceId: device.id,
        deviceName: device.name ?? 'bozo',
      });
      await sync();
    },
    [sync, write]
  );

  const disconnect = React.useCallback(() => {
    write({ ...settingsRef.current, deviceId: null, deviceName: null });
    setLastResult(null);
    setLastSyncAt(null);
    setLastSyncBackground(false);
    setBoard(null);
  }, [write]);

  // Boot: settings, then accounts, then whatever we can show.
  React.useEffect(() => {
    (async () => {
      const s = await loadSettings();
      setSettings(s);
      settingsRef.current = s;
      setActiveModelId(s.asrModelId);

      /* A background sync leaves nothing on screen, so without rehydrating its
       * record the app would say "Never" after every cold start no matter how
       * well it had been syncing. */
      const record = await loadLastSync();
      if (record && (record.outcome === 'synced' || record.outcome === 'up-to-date')) {
        setLastSyncAt(record.at);
        setLastSyncBackground(record.background);
      }

      /* Same reasoning as the sync record above: the link runs with nothing on
       * screen, so a cold start has to read back what it did rather than assume it
       * did nothing. */
      await refreshLinkStatus();
      await refreshBoard();

      await loadAccountList();
      setGoogleClientIdState(await loadGoogleClientId());
      setMicrosoftClientIdState(await loadMicrosoftClientId());

      setReady(true);
      /* A note pulled by the headless link while this app was closed may have
       * died before its task was created. The launch is the retry. */
      void sweepTodoist().catch(() => undefined);
    })();
  }, [loadAccountList, refreshBoard, refreshLinkStatus]);

  /* Sync when the app comes to the foreground, and re-read the account list.
   *
   * The sync half is the closest thing to "it just works" that the connection
   * model allows: the board advertises after each wake and sleeps regardless, so
   * the app cannot choose the moment - but a user picking up their phone is a good
   * proxy for being near the board, and it costs one bounded scan that finds
   * nothing when it fails. The account-list half keeps the picker honest about
   * accounts that can be signed out from another screen while this app is off
   * screen.
   *
   * The cool-down is what makes closing and reopening the app a few times in a row
   * survivable. Every reopen is an 'active' transition, so without it three taps
   * meant three sync attempts - each one spinning the radio through a scan and a
   * connect, and each one able to fail and overwrite a perfectly good result with
   * an error. The board cannot have changed in the seconds between them, so the
   * second and third attempts had nothing to gain and a badge to lose. */
  React.useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      /* Both halves of this can change while the app is off screen - Android can
       * stop the service, and the user can grant the battery exemption from the
       * system dialog - so it is re-read rather than remembered. */
      void refreshLinkStatus();
      /* Written by the standing link while the app was off screen, so it is read
       * back rather than remembered - same reason as the link status above. */
      void refreshBoard();
      /* A background read can have marked an account as needing re-authorisation
       * while the app was off screen; that row is the only place it shows. */
      void loadAccountList();
      const s = settingsRef.current;
      if (!s.autoSync || !s.deviceId) return;
      if (Date.now() - lastAutoSyncRef.current < AUTO_SYNC_COOLDOWN_MS) return;
      lastAutoSyncRef.current = Date.now();
      void sync();
    });
    return () => sub.remove();
  }, [loadAccountList, refreshBoard, refreshLinkStatus, sync]);

  React.useEffect(() => {
    if (!ready) return;
    void refreshBoard();
    const timer = setInterval(() => void refreshBoard(), BOARD_REFRESH_MS);
    return () => clearInterval(timer);
  }, [ready, refreshBoard]);

  /* Keep the foreground service matched to the setting. Starting it is what makes
   * the board able to ask for days at all - see src/ble/link.ts. */
  React.useEffect(() => {
    if (!ready) return;
    /* The pairing is part of the condition, not just the toggle. A foreground
     * service costs a permanent notification AND an untimed wake lock that RN takes
     * inside HeadlessJsTaskService, so starting one before there is a board to
     * listen for buys nothing and spends real battery - the link would arm, find no
     * deviceId, stand down, and leave the service up. Pairing re-runs this effect. */
    if (settings.backgroundSync && settings.deviceId) {
      /* Declared in the module's manifest but never requested, which on Android 13+
       * means the service's notification can be silently absent. The service runs
       * either way; the user just has no way to see that it does, and an invisible
       * background feature is one nobody believes in. */
      if (Platform.OS === 'android') {
        void PermissionsAndroid.request('android.permission.POST_NOTIFICATIONS');
      }
      startLinkService();
    } else {
      /* Both halves, in this order. Stopping the service alone left runLink()'s
       * loop reconnecting for as long as the app process happened to live, so
       * switching the toggle off looked like it had done nothing. */
      stopLink();
      stopLinkService();
    }
    void refreshLinkStatus();
  }, [ready, refreshLinkStatus, settings.backgroundSync, settings.deviceId]);

  const value: DeviceState = {
    ready,
    settings,
    update,
    updateSlot,
    calendars,
    accounts,
    accountBusy,
    signingProvider,
    signIn,
    signOut,
    refreshAccount,
    googleClientId,
    setGoogleClientId,
    microsoftClientId,
    setMicrosoftClientId,
    preview,
    refreshPreview,
    board,
    syncing,
    lastResult,
    lastSyncAt,
    lastSyncBackground,
    logLines,
    sync,
    pair,
    disconnect,
    linkStatus,
    refreshLinkStatus,
    requestBatteryExemption,
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
