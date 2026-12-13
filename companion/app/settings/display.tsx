import { Screen } from '~/components/screen';
import { Status } from '~/components/status';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '~/components/ui/alert-dialog';
import { Button } from '~/components/ui/button';
import { Icon } from '~/components/ui/icon';
import { Input } from '~/components/ui/input';
import { Text } from '~/components/ui/text';
import { hasCalendars, lastSyncAgo } from '~/lib/board';
import { cn } from '~/lib/utils';
import {
  openBleSettings,
  openLocationSettings,
  scanForDevices,
  type BleScanProblem,
} from '~/src/ble/adapter';
import type { FoundDevice } from '~/src/ble/transport';
import { trimPhoneName } from '~/src/store/settings';
import { useDevice } from '~/src/state/device';
import { useFocusEffect } from 'expo-router';
import { Radio } from 'lucide-react-native';
import * as React from 'react';
import { Pressable, View } from 'react-native';

/* How long one scan pass runs. A scan that ends early is an empty list, not a
 * wrong one. */
const SCAN_MS = 6000;

/* How often the link status re-reads while this screen is open; Android can
 * change it from a system dialog. */
const STATUS_POLL_MS = 3000;

export default function DisplayScreen() {
  const {
    settings,
    update,
    pair,
    disconnect,
    syncing,
    board,
    lastSyncAt,
    linkStatus,
    refreshLinkStatus,
    requestBatteryExemption,
  } = useDevice();

  const [devices, setDevices] = React.useState<FoundDevice[]>([]);
  const [scanning, setScanning] = React.useState(false);
  const [scanError, setScanError] = React.useState<BleScanProblem | null>(null);
  const [pairingId, setPairingId] = React.useState<string | null>(null);

  const runScan = React.useCallback(() => {
    setDevices([]);
    setScanError(null);
    setScanning(true);
    const stop = scanForDevices(
      (d) => setDevices((prev) => (prev.some((x) => x.id === d.id) ? prev : [...prev, d])),
      (problem) => setScanError(problem)
    );
    const timer = setTimeout(() => {
      stop();
      setScanning(false);
    }, SCAN_MS);
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, []);

  useFocusEffect(
    React.useCallback(() => {
      void refreshLinkStatus();
      const id = setInterval(() => void refreshLinkStatus(), STATUS_POLL_MS);
      return () => clearInterval(id);
    }, [refreshLinkStatus])
  );

  // Scan once on mount. Pull-to-refresh (below) starts another pass; the cleanup
  // here covers navigating away mid-scan, which must not leave the radio scanning.
  React.useEffect(() => runScan(), [runScan]);

  const handlePair = React.useCallback(
    async (d: FoundDevice) => {
      setPairingId(d.id);
      try {
        await pair(d);
      } finally {
        setPairingId(null);
      }
    },
    [pair]
  );

  const paired = settings.deviceId !== null;
  const configured = hasCalendars(settings);
  const sub = paired
    ? `Last sync ${lastSyncAgo(board, lastSyncAt, configured)}.`
    : 'Wake the display, then pair it. Scanning takes six seconds.';

  return (
    <Screen
      title="Display"
      sub={sub}
      back
      refreshing={scanning}
      onRefresh={() =>
        new Promise<void>((resolve) => {
          const cleanup = runScan();
          setTimeout(() => {
            cleanup();
            resolve();
          }, SCAN_MS);
        })
      }>
      <View className="gap-3 px-[18px]">
        {paired ? (
          <View className="gap-3 rounded-lg border border-border bg-card px-3 py-3">
            <View className="flex-row items-center gap-3">
              <View className="h-9 w-9 items-center justify-center rounded-md bg-pop">
                <Text className="font-mono-bd text-xs text-pop-foreground">EC</Text>
              </View>
              <View className="min-w-0 flex-1">
                <Text className="font-sans-sb text-sm text-foreground">
                  {settings.deviceName ?? 'bozo'}
                </Text>
                <Text className="mt-0.5 font-mono text-xs text-muted-foreground">
                  {settings.deviceId}
                </Text>
              </View>
              <Status tone={board ? 'ok' : 'idle'}>{board ? 'Paired' : 'No reply yet'}</Status>
            </View>

            <View className="flex-row items-center justify-between gap-3 border-t border-border pt-2">
              <Text className="font-sans text-xs text-muted-foreground">
                Last sync{' '}
                <Text className="font-mono text-xs text-foreground">
                  {lastSyncAgo(board, lastSyncAt, configured)}
                </Text>
              </Text>
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Pressable accessibilityRole="button">
                    <Text className="font-sans text-xs text-destructive underline">Disconnect</Text>
                  </Pressable>
                </AlertDialogTrigger>
                <AlertDialogContent className="rounded-lg border-border bg-card">
                  <AlertDialogHeader>
                    <AlertDialogTitle className="font-sans-sb text-lg text-foreground">
                      Disconnect {settings.deviceName ?? 'this display'}?
                    </AlertDialogTitle>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel className="rounded-md border-border">
                      <Text className="font-sans-md text-sm">Cancel</Text>
                    </AlertDialogCancel>
                    <AlertDialogAction className="rounded-md bg-destructive" onPress={disconnect}>
                      <Text className="font-sans-md text-sm text-destructive-foreground">
                        Disconnect
                      </Text>
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </View>
          </View>
        ) : null}

        <View className="mt-1 flex-row items-baseline justify-between">
          <Text className="font-sans-sb text-xs text-muted-foreground">Link</Text>
          <Text className="font-sans text-xs text-dim">Always on</Text>
        </View>
        <View className="overflow-hidden rounded-lg border border-border bg-card">
          <LinkRow
            title="Standing link"
            description="Bluetooth"
            value={!paired ? 'Not paired' : linkStatus.serviceRunning ? 'Running' : 'Stopped'}
            fault={paired && !linkStatus.serviceRunning}
          />
          <LinkRow
            divider
            title="Battery optimisation"
            description={
              linkStatus.batteryOptimised
                ? 'Android may stop the display reaching this phone'
                : 'Android'
            }
            value={linkStatus.batteryOptimised ? 'Restricted' : 'Unrestricted'}
            fault={linkStatus.batteryOptimised}
            action={linkStatus.batteryOptimised ? 'Allow' : undefined}
            onAction={requestBatteryExemption}
          />
        </View>

        <Text className="mt-1 font-sans-sb text-xs text-muted-foreground">This phone</Text>
        <View className="rounded-lg border border-border bg-card px-3 py-3">
          <Text className="mb-1.5 font-sans text-xs text-muted-foreground">Name</Text>
          <Input
            value={settings.phoneName ?? ''}
            onChangeText={(name) => update({ phoneName: trimPhoneName(name) })}
            placeholder="Phone name"
            className="h-10 rounded-md border-border bg-background font-sans text-sm text-foreground"
          />
        </View>

        <View className="mt-1 flex-row items-baseline justify-between">
          <Text className="font-sans-sb text-xs text-muted-foreground">Found nearby</Text>
          {scanning ? <Text className="font-sans text-xs text-dim">Scanning…</Text> : null}
        </View>

        {scanError ? (
          <View className="gap-2">
            <Text className="font-sans text-xs leading-5 text-destructive">
              {scanError.message}
            </Text>
            {/* Only when there is somewhere to go: Android stops showing the prompt
                after a second denial, and scan on 30 and below also dies with the
                system location switch off. */}
            {scanError.fix ? (
              <Button
                variant="outline"
                className="h-9 self-start rounded-md border-border px-3"
                onPress={() => {
                  /* A ROM with no handler for the location intent just leaves us here. */
                  const open =
                    scanError.fix === 'location' ? openLocationSettings : openBleSettings;
                  void open().catch(() => {});
                }}>
                <Text className="font-sans-md text-xs text-foreground">
                  {scanError.fix === 'location' ? 'Location settings' : 'App settings'}
                </Text>
              </Button>
            ) : null}
          </View>
        ) : null}

        {devices.map((d) => {
          const isPaired = d.id === settings.deviceId;
          const isPairingThis = pairingId === d.id;
          return (
            <View
              key={d.id}
              className="flex-row items-center gap-2.5 rounded-lg border border-border bg-card px-3 py-2.5">
              <Icon as={Radio} className="text-muted-foreground" size={17} />
              <Text className="min-w-0 flex-1 font-sans-md text-sm text-foreground">
                {d.name ?? 'bozo'}
              </Text>

              {isPaired ? (
                <Text className="font-sans text-xs text-muted-foreground">Paired</Text>
              ) : (
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button
                      variant="outline"
                      disabled={syncing || isPairingThis}
                      className="h-9 rounded-md border-border px-3">
                      <Text className="font-sans-md text-xs text-foreground">
                        {isPairingThis ? 'Pairing…' : 'Pair'}
                      </Text>
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent className="rounded-lg border-border bg-card">
                    <AlertDialogHeader>
                      <AlertDialogTitle className="font-sans-sb text-lg text-foreground">
                        Pair {d.name ?? 'this display'}?
                      </AlertDialogTitle>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel className="rounded-md border-border">
                        <Text className="font-sans-md text-sm">Cancel</Text>
                      </AlertDialogCancel>
                      <AlertDialogAction
                        className="rounded-md bg-foreground"
                        onPress={() => void handlePair(d)}>
                        <Text className="font-sans-md text-sm text-background">Pair</Text>
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              )}
            </View>
          );
        })}

        {scanning ? (
          <View className="gap-2">
            {[0, 1].map((i) => (
              <View key={i} className="h-12 rounded-lg border border-border bg-card opacity-60" />
            ))}
          </View>
        ) : devices.length === 0 ? (
          <Text className="font-sans text-sm text-muted-foreground">
            Nothing found. Wake the display and try again.
          </Text>
        ) : null}
      </View>
    </Screen>
  );
}

function LinkRow({
  title,
  description,
  value,
  fault,
  action,
  onAction,
  divider,
}: {
  title: string;
  description: string;
  value: string;
  fault?: boolean;
  action?: string;
  onAction?: () => void;
  divider?: boolean;
}) {
  return (
    <View
      className={cn(
        'flex-row items-center gap-3 px-3 py-2.5',
        divider && 'border-t border-border'
      )}>
      <View className="min-w-0 flex-1">
        <Text className="font-sans-md text-sm text-foreground">{title}</Text>
        <Text className="mt-0.5 font-sans text-xs text-dim">{description}</Text>
      </View>
      <Text
        className={cn('font-sans text-xs', fault ? 'text-destructive' : 'text-muted-foreground')}>
        {value}
      </Text>
      {action && onAction ? (
        <Pressable onPress={onAction} accessibilityRole="button">
          <Text className="font-sans text-xs text-pop underline">{action}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
