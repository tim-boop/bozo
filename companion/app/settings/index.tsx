import { Screen } from '~/components/screen';
import { SettingsRow } from '~/components/settings-row';
import { Icon } from '~/components/ui/icon';
import { Text } from '~/components/ui/text';
import { useAccent } from '~/lib/accent';
import { freshBoard, hasCalendars, lastSyncAgo } from '~/lib/board';
import { isModelDownloaded, modelById } from '~/src/notes/asr/models';
import {
  loadTodoistConfig,
  loadTodoistToken,
  type TodoistConfig,
} from '~/src/integrations/todoist/store';
import { BoardState } from '~/src/protocol/types';
import { useDevice } from '~/src/state/device';
import Constants from 'expo-constants';
import { useFocusEffect, useRouter } from 'expo-router';
import { Layers, Mic, Monitor, Plug, Sun } from 'lucide-react-native';
import * as React from 'react';
import { Pressable, View } from 'react-native';

/* The hub. Five areas, one row each, each row saying what it is set to. */
export default function SettingsScreen() {
  const { settings, accounts, board, syncing, lastResult, lastSyncAt, linkStatus } = useDevice();
  const { accent } = useAccent();
  const router = useRouter();
  const [todoist, setTodoist] = React.useState<TodoistConfig | null>(null);
  const [hasTodoistToken, setHasTodoistToken] = React.useState(false);

  useFocusEffect(
    React.useCallback(() => {
      let alive = true;
      void (async () => {
        const [config, token] = await Promise.all([loadTodoistConfig(), loadTodoistToken()]);
        if (!alive) return;
        setTodoist(config);
        setHasTodoistToken(!!token);
      })();
      return () => {
        alive = false;
      };
    }, [])
  );

  const revoked = accounts.filter((a) => a.authError).length;
  const accountsValue =
    revoked > 0
      ? 'Sign-in needed'
      : accounts.length === 0
        ? 'None yet'
        : `${accounts.length} signed in`;

  const paired = settings.deviceId !== null;
  const displayValue = linkStatus.batteryOptimised
    ? 'Needs attention'
    : !paired
      ? 'No display paired'
      : `${settings.deviceName ?? 'bozo'}, ${statePhrase(board).toLowerCase()}`;

  const activeModel = modelById(settings.asrModelId);
  const modelReady =
    activeModel !== null && activeModel.kind !== 'stub' && isModelDownloaded(activeModel.id);

  const todoistValue = todoist?.enabled
    ? !hasTodoistToken
      ? 'Needs setup'
      : !todoist.projectId
        ? 'Choose project'
        : (todoist.projectName ?? 'On')
    : 'Off';
  const todoistFault = !!todoist?.enabled && (!hasTodoistToken || !todoist.projectId);

  const battery = board?.status.batteryPct;
  const state = statePhrase(board);
  const configured = hasCalendars(settings);
  const sub = paired
    ? `${state}; last sync ${lastSyncAgo(board, lastSyncAt, configured)}.`
    : 'No board paired. Pair one on the Display screen.';
  const version = Constants.expoConfig?.version ?? '';

  return (
    <Screen title="Settings" sub={sub}>
      <View className="gap-3 px-[18px]">
        {paired ? (
          <View className="flex-row items-center gap-3 rounded-lg border border-border bg-card px-3 py-2.5">
            <View className="h-9 w-9 items-center justify-center rounded-md bg-pop">
              <Text className="font-mono-bd text-xs text-pop-foreground">EC</Text>
            </View>
            <View className="min-w-0 flex-1">
              <Text className="font-sans-sb text-sm text-foreground">
                {settings.deviceName ?? 'bozo'}
              </Text>
              <Text className="mt-0.5 font-sans text-xs text-muted-foreground">
                Paired, {state.toLowerCase()}
                {battery === undefined ? '' : `, ${battery}%`}
              </Text>
            </View>
          </View>
        ) : (
          <Pressable
            onPress={() => router.push('/settings/display')}
            accessibilityRole="button"
            className="flex-row items-center gap-3 rounded-lg border border-border bg-card px-3 py-2.5">
            <View className="h-9 w-9 items-center justify-center rounded-md border border-border bg-secondary">
              <Icon as={Monitor} size={16} className="text-muted-foreground" />
            </View>
            <View className="min-w-0 flex-1">
              <Text className="font-sans-sb text-sm text-foreground">No display paired</Text>
              <Text className="mt-0.5 font-sans text-xs text-muted-foreground">
                Wake it, then scan
              </Text>
            </View>
            <Text className="font-sans text-xs text-pop underline">Pair</Text>
          </Pressable>
        )}

        <View className="overflow-hidden rounded-lg border border-border bg-card">
          <SettingsRow
            title="Calendars"
            description="Google and Microsoft, read only"
            value={accountsValue}
            fault={revoked > 0}
            icon={<Icon as={Layers} size={14} className="text-muted-foreground" />}
            onPress={() => router.push('/settings/accounts')}
          />
          <SettingsRow
            divider
            title="Display"
            description="Panel and link"
            value={displayValue}
            fault={linkStatus.batteryOptimised}
            icon={<Icon as={Monitor} size={14} className="text-muted-foreground" />}
            onPress={() => router.push('/settings/display')}
          />
          <SettingsRow
            divider
            title="Transcription"
            description="On this phone"
            value={modelReady && activeModel ? activeModel.label : 'No model'}
            fault={!modelReady}
            icon={<Icon as={Mic} size={14} className="text-muted-foreground" />}
            onPress={() => router.push('/settings/transcription')}
          />
          <SettingsRow
            divider
            title="Integrations"
            description="Voice notes to tasks"
            value={todoistValue}
            fault={todoistFault}
            icon={<Icon as={Plug} size={14} className="text-muted-foreground" />}
            onPress={() => router.push('/settings/integrations')}
          />
          <SettingsRow
            divider
            title="Appearance"
            description="Theme and signal"
            value={`${accent.name}, ${settings.theme === 'dark' ? 'Ink' : 'Paper'}`}
            icon={<Icon as={Sun} size={14} className="text-muted-foreground" />}
            onPress={() => router.push('/settings/appearance')}
          />
        </View>

        <View className="mt-1">
          <RowLine label="Board" value={settings.deviceId ?? 'Not paired'} mono={paired} />
          <RowLine label="Last sync" value={lastSyncAgo(board, lastSyncAt, configured)} />
          {lastResult?.error ? (
            <Text className="pt-1 font-sans text-xs leading-5 text-destructive">
              {lastResult.error}
            </Text>
          ) : null}
        </View>

        <View className="mt-2 flex-row justify-between gap-3">
          <Text className="font-mono text-xs text-dim">bozo {version}</Text>
          <Text className="font-mono text-xs text-dim">fw {board ? firmware(board) : '—'}</Text>
        </View>
      </View>
    </Screen>
  );
}

function RowLine({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <View className="flex-row items-center justify-between border-b border-border py-2">
      <Text className="font-sans text-xs text-muted-foreground">{label}</Text>
      <Text
        className={
          mono ? 'font-mono text-xs text-foreground' : 'font-sans text-xs text-foreground'
        }>
        {value}
      </Text>
    </View>
  );
}

function statePhrase(board: ReturnType<typeof useDevice>['board']): string {
  if (!board) return 'No reply';
  if (board.status.state === BoardState.Sleeping) {
    const wake = board.status.nextWakeEpoch;
    if (wake && wake * 1000 > Date.now()) return `Asleep until ${clock12(wake)}`;
    return 'Asleep';
  }
  return freshBoard(board) ? 'Awake' : 'Asleep';
}

function clock12(epochSec: number): string {
  const d = new Date(epochSec * 1000);
  const h = d.getHours();
  const m = String(d.getMinutes()).padStart(2, '0');
  return `${h % 12 || 12}:${m}${h < 12 ? 'a' : 'p'}`;
}

function firmware(board: NonNullable<ReturnType<typeof useDevice>['board']>): string {
  const { fwMajor, fwMinor, fwPatch } = board.status;
  return fwPatch === undefined ? `${fwMajor}.${fwMinor}` : `${fwMajor}.${fwMinor}.${fwPatch}`;
}
