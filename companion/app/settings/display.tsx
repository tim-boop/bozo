import { Screen, Section, SectionLabel } from '~/components/screen';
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
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';
import { Card } from '~/components/ui/card';
import { Icon } from '~/components/ui/icon';
import { Input } from '~/components/ui/input';
import { Label } from '~/components/ui/label';
import { Separator } from '~/components/ui/separator';
import { Skeleton } from '~/components/ui/skeleton';
import { Text } from '~/components/ui/text';
import { boardActivity, boardBadge } from '~/lib/board';
import {
  openBleSettings,
  openLocationSettings,
  scanForDevices,
  type BleScanProblem,
} from '~/src/ble/adapter';
import { trimPhoneName } from '~/src/store/settings';
import { useDevice } from '~/src/state/device';
import type { FoundDevice } from '~/src/ble/transport';
import { useFocusEffect } from 'expo-router';
import { BatteryWarning, Radio } from 'lucide-react-native';
import * as React from 'react';
import { View } from 'react-native';

/* How long one scan pass runs. The device only advertises for a few seconds
 * after a wake, so this is generous rather than tight - a scan that ends too
 * early just means an empty list, not a wrong one. */
const SCAN_MS = 6000;

/* How often the link status re-reads itself while this screen is open. Only the
 * battery-optimisation half is shown, and only when it is true, but Android can
 * change it from a system dialog while this screen is up. */
const STATUS_POLL_MS = 3000;

export default function DisplayScreen() {
  const {
    settings,
    update,
    pair,
    disconnect,
    syncing,
    board,
    lastResult,
    lastSyncAt,
    lastSyncBackground,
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
      (problem) => setScanError(problem),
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
    }, [refreshLinkStatus]),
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
    [pair],
  );

  const paired = settings.deviceId !== null;
  const badge = boardBadge({
    syncing,
    board,
    failed: lastResult?.outcome === 'failed',
    everSeen: board !== null || lastSyncAt !== null,
  });

  return (
    <Screen
      title="Display"
      back
      refreshing={scanning}
      onRefresh={() => new Promise<void>((resolve) => {
        const cleanup = runScan();
        setTimeout(() => {
          cleanup();
          resolve();
        }, SCAN_MS);
      })}>
      {paired ? (
        <Section label="Connected">
          <Card className="gap-0 rounded-lg border border-border bg-card p-4">
            <View className="flex-row items-center gap-3">
              <View className="flex-1">
                <Text className="font-mono-md text-base text-foreground">
                  {settings.deviceName ?? 'bozo'}
                </Text>
                <Text className="font-mono text-xs text-muted-foreground">
                  {settings.deviceId}
                </Text>
              </View>
              <Badge variant="outline" className="rounded-sm border-border px-2">
                <Text className="font-mono-bd text-xs uppercase tracking-label text-muted-foreground">
                  {badge.label}
                </Text>
              </Badge>
            </View>

            <Separator className="my-4 bg-border" />

            <View className="flex-row items-center justify-between gap-3">
              <Text className="flex-1 font-mono text-xs text-muted-foreground">
                {boardActivity(board, lastSyncAt, lastSyncBackground)}
              </Text>
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button variant="outline" className="h-9 rounded-md border-border px-4">
                    <Text className="font-mono-md text-xs uppercase tracking-label text-foreground">
                      Disconnect
                    </Text>
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent className="rounded-lg border-border bg-card">
                  <AlertDialogHeader>
                    <AlertDialogTitle className="font-mono-bd text-lg text-foreground">
                      Disconnect {settings.deviceName ?? 'this display'}?
                    </AlertDialogTitle>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel className="rounded-md border-border">
                      <Text className="font-mono-md text-sm">Cancel</Text>
                    </AlertDialogCancel>
                    <AlertDialogAction className="rounded-md bg-pop" onPress={disconnect}>
                      <Text className="font-mono-md text-sm text-pop-foreground">Disconnect</Text>
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </View>
          </Card>

          {/* Only when Android is actually throttling us, so it is a fault report
              rather than one more permanent nag to learn to ignore. The link is
              always on now; this is the one thing that can silently stop it. */}
          {linkStatus.batteryOptimised ? (
            <Card className="gap-0 rounded-lg border border-border bg-card p-4">
              <View className="flex-row items-center gap-3">
                <Icon as={BatteryWarning} size={16} className="text-muted-foreground" />
                <Text className="flex-1 font-mono text-xs leading-5 text-muted-foreground">
                  Android may stop the display reaching this phone.
                </Text>
                <Button
                  variant="outline"
                  className="h-9 rounded-md border-border px-4"
                  onPress={requestBatteryExemption}>
                  <Text className="font-mono-md text-xs uppercase tracking-label text-foreground">
                    Allow
                  </Text>
                </Button>
              </View>
            </Card>
          ) : null}
        </Section>
      ) : null}

      <Section label="This phone">
        <Card className="gap-0 rounded-lg border border-border bg-card p-4">
          <View className="gap-2">
            <Label>
              <SectionLabel>Name</SectionLabel>
            </Label>
            <Input
              value={settings.phoneName ?? ''}
              onChangeText={(name) => update({ phoneName: trimPhoneName(name) })}
              placeholder="Phone name"
              className="h-10 rounded-md border-border bg-background font-mono text-sm text-foreground"
            />
          </View>
        </Card>
      </Section>

      <Section label="Found nearby">
        {scanError ? (
          <View className="gap-2">
            <Text className="font-mono text-xs leading-5 text-destructive">
              {scanError.message}
            </Text>
            {/* Only when there is somewhere to go: Android stops showing the prompt
                after a second denial, and scan on 30 and below also dies with the
                system location switch off. */}
            {scanError.fix ? (
              <Button
                variant="outline"
                className="h-9 self-start rounded-md border-border px-4"
                onPress={() => {
                  /* A ROM with no handler for the location intent just leaves us here. */
                  const open = scanError.fix === 'location' ? openLocationSettings : openBleSettings;
                  void open().catch(() => {});
                }}>
                <Text className="font-mono-md text-xs uppercase tracking-label text-foreground">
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
            <Card key={d.id} className="gap-0 rounded-lg border border-border bg-card p-4">
              <View className="flex-row items-center gap-3">
                <Icon as={Radio} className="text-muted-foreground" size={17} />
                <Text className="flex-1 font-mono-md text-base text-foreground">
                  {d.name ?? 'bozo'}
                </Text>

                {isPaired ? (
                  <Badge variant="outline" className="rounded-sm border-border px-2">
                    <Text className="font-mono text-xs uppercase tracking-label text-muted-foreground">
                      Paired
                    </Text>
                  </Badge>
                ) : (
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button
                        variant="outline"
                        disabled={syncing || isPairingThis}
                        className="h-9 rounded-md border-border px-4">
                        <Text className="font-mono-md text-xs uppercase tracking-label text-foreground">
                          {isPairingThis ? 'Pairing…' : 'Pair'}
                        </Text>
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent className="rounded-lg border-border bg-card">
                      <AlertDialogHeader>
                        <AlertDialogTitle className="font-mono-bd text-lg text-foreground">
                          Pair {d.name ?? 'this display'}?
                        </AlertDialogTitle>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel className="rounded-md border-border">
                          <Text className="font-mono-md text-sm">Cancel</Text>
                        </AlertDialogCancel>
                        <AlertDialogAction
                          className="rounded-md bg-pop"
                          onPress={() => void handlePair(d)}>
                          <Text className="font-mono-md text-sm text-pop-foreground">Pair</Text>
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                )}
              </View>
            </Card>
          );
        })}

        {scanning ? (
          <Card className="gap-0 rounded-lg border border-border bg-card p-4">
            <View className="flex-row items-center gap-3">
              <Skeleton className="h-4 w-4 rounded-sm bg-secondary" />
              <Skeleton className="h-3 w-32 rounded-sm bg-secondary" />
            </View>
          </Card>
        ) : devices.length === 0 ? (
          <Text className="font-mono text-sm text-muted-foreground">Nothing found.</Text>
        ) : null}
      </Section>
    </Screen>
  );
}
