import { Screen, Section, SectionLabel } from '~/components/screen';
import { DeviceGlyph } from '~/components/panel-glyph';
import { Wordmark } from '~/components/wordmark';
import { Avatar, AvatarFallback } from '~/components/ui/avatar';
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';
import { Card } from '~/components/ui/card';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '~/components/ui/dropdown-menu';
import { Icon } from '~/components/ui/icon';
import { Progress } from '~/components/ui/progress';
import { Separator } from '~/components/ui/separator';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '~/components/ui/tabs';
import { Text } from '~/components/ui/text';
import { boardActivity, boardBadge, boardFirmware } from '~/lib/board';
import { nowMinutes, sameDate, spineLabel } from '~/lib/format';
import { activeSlots } from '~/src/store/settings';
import { today, useDevice } from '~/src/state/device';
import type { BoardRecord } from '~/src/store/boardstatus';
import type { CalEvent } from '~/src/protocol/types';
import { EllipsisVertical, RefreshCw } from 'lucide-react-native';
import { useRouter } from 'expo-router';
import * as React from 'react';
import { useWindowDimensions, View } from 'react-native';

export default function TodayScreen() {
  const {
    ready, settings,
    preview, refreshPreview, syncing, sync, lastResult, lastSyncAt, lastSyncBackground,
    board, disconnect,
  } = useDevice();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const [slot, setSlot] = React.useState('0');

  const day = today();
  const slots = activeSlots(settings);
  const paired = settings.deviceId !== null;

  return (
    <Screen
      title="bozo"
      titleElement={<Wordmark height={68} /> /* 2x text-display's 34px line-height */}
      refreshing={syncing}
      onRefresh={paired ? sync : refreshPreview}>
      <Section label="Status">
        {paired ? (
          <Card className="gap-0 border-border rounded-lg border bg-card p-4">
            <View className="flex-row items-center gap-3">
              <Avatar alt="display" className="h-9 w-9 rounded-lg bg-secondary">
                <AvatarFallback className="rounded-lg bg-secondary">
                  <Text className="font-mono-bd text-xs text-foreground">EC</Text>
                </AvatarFallback>
              </Avatar>

              <View className="flex-1">
                <Text className="font-mono-md text-base text-foreground">
                  {settings.deviceName ?? 'bozo'}
                </Text>
                <Text className="font-mono text-xs text-muted-foreground">
                  {settings.deviceId}
                </Text>
              </View>

              <StateBadge
                {...boardBadge({
                  syncing,
                  board,
                  failed: lastResult?.outcome === 'failed',
                  everSeen: board !== null || lastSyncAt !== null,
                })}
              />

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" className="h-8 w-8">
                    <Icon as={EllipsisVertical} className="text-muted-foreground" size={16} />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent className="w-56 rounded-lg">
                  <DropdownMenuItem onPress={() => void sync()}>
                    <Text className="font-mono text-sm">Sync now</Text>
                  </DropdownMenuItem>
                  <DropdownMenuItem onPress={() => router.push('/settings/display')}>
                    <Text className="font-mono text-sm">Pair a different display</Text>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onPress={disconnect}>
                    <Text className="font-mono text-sm text-foreground">Disconnect</Text>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </View>

            <Separator className="my-4 bg-border" />

            <Battery board={board} />

            <View className="mt-4 flex-row justify-between">
              <Text className="font-mono text-xs text-muted-foreground">
                {syncing ? 'Syncing…' : boardActivity(board, lastSyncAt, lastSyncBackground)}
              </Text>
              <Text className="font-mono text-xs text-muted-foreground">
                {board
                  ? `fw ${boardFirmware(board.status)}`
                  : 'fw —'}
              </Text>
            </View>

            {lastResult?.error ? (
              <Text className="mt-3 font-mono text-xs leading-5 text-destructive">
                {lastResult.error}
              </Text>
            ) : null}
          </Card>
        ) : (
          <Notice
            title="No display paired"
            body="Wake your display with either button, then pair it."
            action="Pair"
            onPress={() => router.push('/settings/display')}
          />
        )}
      </Section>

      <View className="gap-3 px-6">
        <SectionLabel>On the panel</SectionLabel>
        <Tabs value={slot} onValueChange={setSlot}>
          {/* The glyph first, the slot switcher below it - so the logo and
              the full board are both visible together without the tab bar
              spending height above the drawing. Tabs doesn't care about
              JSX order between List and Content, only matching `value`s. */}
          {slots.map((s, i) => (
            <TabsContent key={i} value={String(i)} className="items-center gap-0">
              {/* The board at life size - lay the real one on top and the
                  outlines meet. `width - 48` is the screen's px-6 gutters, and
                  is only a floor: a phone too narrow for 39.8mm shrinks the
                  drawing rather than clipping it. */}
              <DeviceGlyph
                maxWidth={width - 48}
                day={{
                  dateLabel: spineLabel(day),
                  events: ready ? eventsForToday(preview[i]?.days, day) : [],
                  nowMin: nowMinutes(),
                  modeFlag: 'DAY',
                  sourceFlag: s.name,
                  placeholder: s.calendarIds.length === 0 ? 'NO CALENDARS' : undefined,
                }}
              />
            </TabsContent>
          ))}

          <TabsList className="mt-4 h-9 w-full flex-row rounded-lg bg-secondary">
            {slots.map((s, i) => (
              <TabsTrigger key={i} value={String(i)} className="flex-1 rounded-md">
                <Text className="font-mono-md text-xs uppercase tracking-label">{s.name}</Text>
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </View>

      <Section>
        <Button
          variant="outline"
          disabled={syncing}
          onPress={() => void sync()}
          className="h-11 flex-row gap-2 rounded-lg border-border">
          <Icon as={RefreshCw} className="text-foreground" size={15} />
          <Text className="font-mono-md text-sm text-foreground">
            {syncing ? 'Syncing…' : paired ? 'Sync now' : 'Find and sync'}
          </Text>
        </Button>
      </Section>
    </Screen>
  );
}

/* Today's row out of the seven-day window the sync maintains. The window starts
 * yesterday, so this is a date match rather than an index - and it has to be, because
 * the window is built once and the day rolls over underneath it. */
function eventsForToday(days: { date: any; events: CalEvent[] }[] | undefined, day: any) {
  return days?.find((d) => sameDate(d.date, day))?.events ?? [];
}

/* The board's battery, from whichever path last heard it - which is usually the
 * standing link, not a foreground sync. Absent is a real state, not zero: a display
 * that has never been met has no battery reading, and showing 0% would read as a
 * flat one. */
function Battery({ board }: { board: BoardRecord | null }) {
  const pct = board?.status.batteryPct ?? null;
  const charging = board?.status.charging === true;

  return (
    <View className="gap-2">
      <View className="flex-row items-center justify-between">
        <SectionLabel>Battery</SectionLabel>
        <Text className="font-mono-md text-sm text-foreground">
          {pct === null ? '—' : `${pct}%${charging ? ' · charging' : ''}`}
        </Text>
      </View>
      <Progress value={pct ?? 0} className="h-1 rounded-none bg-secondary" indicatorClassName="bg-pop" />
    </View>
  );
}

function StateBadge({ label }: { label: string }) {
  return (
    <Badge variant="default" className="rounded-sm border-0 bg-pop px-2">
      <Text className="font-mono-bd text-xs uppercase tracking-label text-pop-foreground">
        {label}
      </Text>
    </Badge>
  );
}

function Notice({
  title,
  body,
  action,
  onPress,
}: {
  title: string;
  body: string;
  action: string;
  onPress: () => void;
}) {
  /* Composed from Card + Text rather than <Alert>: Alert positions its icon in an
     absolutely-positioned slot that clips the glyph to a sliver on Android. See
     docs/COMPONENTS.md. */
  return (
    <Card className="gap-0 rounded-lg border border-border bg-card p-4">
      <Text className="font-mono-md text-sm text-foreground">{title}</Text>
      <Text className="mt-1 font-mono text-xs leading-5 text-muted-foreground">{body}</Text>
      <Button
        variant="outline"
        onPress={onPress}
        className="mt-3 h-9 self-start rounded-md border-border px-4">
        <Text className="font-mono-md text-xs uppercase tracking-label text-foreground">
          {action}
        </Text>
      </Button>
    </Card>
  );
}
