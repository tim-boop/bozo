import { DeviceGlyph } from '~/components/panel-glyph';
import { Screen } from '~/components/screen';
import { Status } from '~/components/status';
import { Button } from '~/components/ui/button';
import { Text } from '~/components/ui/text';
import { nowMinutes, sameDate, spineLabel, weekdayOf } from '~/lib/format';
import { freshBoard, hasCalendars, lastSyncAgo } from '~/lib/board';
import { activeSlots } from '~/src/store/settings';
import { BoardState } from '~/src/protocol/types';
import { today, useDevice } from '~/src/state/device';
import type { BoardRecord } from '~/src/store/boardstatus';
import type { CalEvent } from '~/src/protocol/types';
import { useRouter } from 'expo-router';
import { cssInterop } from 'nativewind';
import * as React from 'react';
import { Animated, Pressable, useWindowDimensions, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

/* NativeWind's Babel pass handles View/Text/Pressable, not Animated.View's
 * member expression. Without this the bars and the slot segment lose their
 * background class and render as empty rectangles on web. */
const AnimatedView = cssInterop(Animated.View, { className: 'style' });

export default function TodayScreen() {
  const {
    ready,
    settings,
    preview,
    refreshPreview,
    syncing,
    sync,
    board,
    accounts,
    calendars,
    lastSyncAt,
    refreshAccount,
  } = useDevice();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const [slot, setSlot] = React.useState(0);
  const [segmentWidth, setSegmentWidth] = React.useState(0);
  const [refreshing, setRefreshing] = React.useState(false);
  const refreshingRef = React.useRef(false);

  const day = today();
  const slots = activeSlots(settings);
  const paired = settings.deviceId !== null;
  const configured = hasCalendars(settings);
  const slotIndex = Math.min(slot, slots.length - 1);
  const active = slots[slotIndex];
  const events = ready ? eventsForToday(preview[slotIndex]?.days, day) : [];
  const now = nowMinutes();
  const dateLabel = `${weekdayOf(day)}, ${day.day} ${monthShort(day.month)}`;
  const revoked = new Set(accounts.filter((a) => a.authError).map((a) => `${a.provider}:${a.id}`));
  const stale = (index: number) =>
    slots[index]?.calendarIds.some((id) =>
      calendars.some((c) => c.id === id && revoked.has(`${c.provider}:${c.accountId}`))
    ) ?? false;

  const refresh = React.useCallback(async () => {
    if (refreshingRef.current || syncing) return;
    refreshingRef.current = true;
    setRefreshing(true);
    try {
      for (const account of accounts) {
        if (account.authError) await refreshAccount(account);
      }
      await (paired ? sync() : refreshPreview());
    } finally {
      refreshingRef.current = false;
      setRefreshing(false);
    }
  }, [accounts, paired, refreshAccount, refreshPreview, sync]);

  const slide = React.useRef(new Animated.Value(0)).current;
  const reduce = useReducedMotion();
  React.useEffect(() => {
    if (reduce) {
      slide.setValue(slotIndex);
      return;
    }
    const anim = Animated.spring(slide, {
      toValue: slotIndex,
      useNativeDriver: false,
      friction: 10,
      tension: 160,
    });
    anim.start();
    return () => anim.stop();
  }, [reduce, slide, slotIndex]);

  return (
    <Screen
      title="Today"
      today
      sub={dateLabel}
      refreshing={refreshing || syncing}
      onRefresh={refresh}>
      <View className="gap-3 px-[18px]">
        {paired ? (
          <View className="rounded-lg border border-border bg-card px-3 py-2.5">
            <View className="flex-row items-center justify-between gap-2">
              <View className="min-w-0 flex-1 flex-row items-baseline gap-2">
                <Text className="font-sans-sb text-sm text-foreground">
                  {settings.deviceName ?? 'bozo'}
                </Text>
                <Text numberOfLines={1} className="font-mono text-xs text-muted-foreground">
                  {settings.deviceId}
                </Text>
              </View>
              <SleepStatus board={board} syncing={syncing} />
            </View>

            <Battery board={board} />

            <View className="mt-1.5 flex-row justify-between gap-2">
              <Text className="font-sans text-xs text-muted-foreground">
                Last sync{' '}
                <Text className="font-mono text-xs text-foreground">
                  {lastSyncAgo(board, lastSyncAt, configured)}
                </Text>
              </Text>
              <Text className="font-sans text-xs text-muted-foreground">
                fw{' '}
                <Text className="font-mono text-xs text-foreground">
                  {board ? firmware(board) : '—'}
                </Text>
              </Text>
            </View>
          </View>
        ) : (
          <View className="gap-3 rounded-lg border border-border bg-card px-3 py-3">
            <View>
              <Text className="font-display text-[36px] leading-[38px] text-foreground">
                No board online.
              </Text>
              <Text className="mt-2 font-sans text-sm leading-5 text-muted-foreground">
                Wake the display with either button, then pair it. Scanning takes six seconds.
              </Text>
            </View>
            <Button
              onPress={() => router.push('/settings/display')}
              className="h-11 rounded-md bg-foreground">
              <Text className="font-sans-md text-sm text-background">Pair a display</Text>
            </Button>
            <Pressable
              onPress={() => router.push('/settings/display')}
              accessibilityRole="button"
              className="items-center py-1">
              <Text className="font-sans text-xs text-muted-foreground underline">
                What you’ll need
              </Text>
            </Pressable>
          </View>
        )}

        {paired ? (
          <View className="overflow-hidden rounded-lg border border-border bg-card">
            <View className="flex-row items-center justify-between border-b border-border px-3 py-2.5">
              <Text className="font-sans-md text-xs text-muted-foreground">On the panel</Text>
              <Text className="font-sans text-xs text-muted-foreground">
                {events.length} {events.length === 1 ? 'event' : 'events'}
              </Text>
            </View>
            <View className="items-center px-2 py-3">
              <DeviceGlyph
                maxWidth={width - 48}
                day={{
                  dateLabel: spineLabel(day),
                  events,
                  nowMin: now,
                  modeFlag: 'DAY',
                  sourceFlag: active?.name,
                  placeholder: active?.calendarIds.length === 0 ? 'NO CALENDARS' : undefined,
                }}
              />
            </View>
            <View className="flex-row items-center justify-between border-t border-border px-3 py-2.5">
              <Text className="font-sans text-xs text-muted-foreground">
                {weekdayOf(day)} {day.day} {monthShort(day.month)}
              </Text>
              <Text className="font-sans text-xs text-muted-foreground">
                Day, {active?.name.toLowerCase() ?? 'slot'}
              </Text>
            </View>
          </View>
        ) : (
          <EmptyBoard />
        )}

        {paired && slots.length > 1 ? (
          <View className="rounded-md border border-border bg-secondary p-1">
            <View
              className="relative"
              onLayout={(e) => setSegmentWidth(e.nativeEvent.layout.width)}>
              {segmentWidth > 0 ? (
                <AnimatedView
                  className="absolute inset-y-0 rounded-[6px] bg-foreground"
                  style={{
                    width: segmentWidth / slots.length,
                    left: slide.interpolate({
                      inputRange: [0, Math.max(1, slots.length - 1)],
                      outputRange: [0, (segmentWidth * (slots.length - 1)) / slots.length],
                    }),
                  }}
                />
              ) : null}
              <View className="flex-row">
                {slots.map((s, i) => (
                  <Pressable
                    key={i}
                    onPress={() => {
                      if (i !== slotIndex) setSlot(i);
                    }}
                    accessibilityRole="tab"
                    accessibilityState={slotIndex === i ? { selected: true } : {}}
                    className="h-8 flex-1 flex-row items-center justify-center gap-1.5 rounded-[6px]">
                    <Text
                      className={
                        slotIndex === i
                          ? 'font-sans-md text-sm text-background'
                          : 'font-sans text-sm text-dim'
                      }>
                      {s.name}
                    </Text>
                    {stale(i) ? <View className="h-1.5 w-1.5 rounded-full bg-destructive" /> : null}
                  </Pressable>
                ))}
              </View>
            </View>
          </View>
        ) : null}
      </View>
    </Screen>
  );
}

function SleepStatus({ board, syncing }: { board: BoardRecord | null; syncing: boolean }) {
  if (syncing) return <Status tone="ok">Syncing</Status>;
  if (board?.status.state === BoardState.Sleeping) {
    const wake = board.status.nextWakeEpoch;
    if (wake && wake * 1000 > Date.now()) {
      return (
        <Status tone="idle">
          Asleep until <Text className="font-mono text-xs">{clock12(wake)}</Text>
        </Status>
      );
    }
    return <Status tone="idle">Asleep</Status>;
  }
  if (freshBoard(board)) return <Status tone="ok">Awake now</Status>;
  if (board) return <Status tone="idle">Asleep</Status>;
  return <Status tone="none">No reply yet</Status>;
}

function Battery({ board }: { board: BoardRecord | null }) {
  const pct = board?.status.batteryPct ?? null;
  const charged = pct === null ? 0 : Math.round(pct / 10);

  return (
    <View className="mt-2 flex-row items-center gap-2">
      <Text className="font-sans text-xs text-muted-foreground">Battery</Text>
      <BatteryBars charged={charged} />
      <Text className="font-mono text-xs text-foreground">{pct === null ? '—' : `${pct}%`}</Text>
    </View>
  );
}

/* The ten bars fill in sequence when the card appears: the one place on Today
 * where a number is easier to read as a shape. */
function BatteryBars({ charged }: { charged: number }) {
  const reduce = useReducedMotion();
  const bars = React.useRef(Array.from({ length: 10 }, () => new Animated.Value(0))).current;

  React.useEffect(() => {
    if (reduce) {
      bars.forEach((bar, i) => bar.setValue(i < charged ? 1 : 0));
      return;
    }
    const anim = Animated.stagger(
      14,
      bars.map((bar, i) =>
        Animated.spring(bar, {
          toValue: i < charged ? 1 : 0,
          useNativeDriver: true,
          friction: 10,
          tension: 160,
        })
      )
    );
    anim.start();
    return () => anim.stop();
  }, [bars, charged, reduce]);

  return (
    <View className="flex-1 flex-row gap-0.5">
      {bars.map((bar, i) => (
        <AnimatedView
          key={i}
          style={{
            flex: 1,
            height: 9,
            borderRadius: 1,
            transformOrigin: 'left',
            transform: [{ scaleX: i < charged ? bar : 1 }],
          }}
          className={i < charged ? 'bg-pop' : 'bg-secondary'}
        />
      ))}
    </View>
  );
}

function EmptyBoard() {
  return (
    <View className="overflow-hidden rounded-lg border border-border bg-card">
      <View className="flex-row items-center justify-between border-b border-border px-3 py-2.5">
        <Text className="font-sans-md text-xs text-muted-foreground">On the panel</Text>
        <Text className="font-sans text-xs text-muted-foreground">No board</Text>
      </View>
      {[0, 1, 2].map((i) => (
        <View
          key={i}
          className="flex-row items-center gap-3 border-b border-border px-3 py-3 opacity-40">
          <Text className="w-10 font-mono text-xs text-dim">--:--</Text>
          <View className="h-2 w-2 rounded-full border border-dashed border-dim" />
          <View className="h-1.5 flex-1 rounded-[1px] bg-secondary" />
        </View>
      ))}
      <View className="items-center px-6 py-10">
        <Text className="text-center font-sans text-xs leading-5 text-dim">
          The panel’s day will appear here.
        </Text>
      </View>
    </View>
  );
}

function eventsForToday(
  days: { date: { year: number; month: number; day: number }; events: CalEvent[] }[] | undefined,
  day: { year: number; month: number; day: number }
) {
  return days?.find((d) => sameDate(d.date, day))?.events ?? [];
}

function clock12(epochSec: number): string {
  const d = new Date(epochSec * 1000);
  const h = d.getHours();
  const m = String(d.getMinutes()).padStart(2, '0');
  return `${h % 12 || 12}:${m}${h < 12 ? 'a' : 'p'}`;
}

function firmware(board: BoardRecord): string {
  const { fwMajor, fwMinor, fwPatch } = board.status;
  return fwPatch === undefined ? `${fwMajor}.${fwMinor}` : `${fwMajor}.${fwMinor}.${fwPatch}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function monthShort(month: number): string {
  return MONTHS[month - 1] ?? '';
}
