import { Text } from '~/components/ui/text';
import { cn } from '~/lib/utils';
import {
  heatmapWeeks,
  levelOf,
  monthLabels,
  WEEKDAY_LABELS,
  type DayCounts,
} from '~/src/notes/activity';
import * as React from 'react';
import { Animated, ScrollView, View } from 'react-native';

/* Direction A: a compact current streak and a quiet best, separated by a gap
 * rather than a dot. The 4+ band is the only accent in the strip; the rest is
 * ink, so the colour stays a pop. This is a drawing of the year, not a control
 * surface: it is one accessibility element, not 371 focus stops. */

const CELL = 9;
const GAP = 2;
const RAIL_W = 22;
const RAIL_GAP = 6;
const MONTH_H = 14;
const MONTH_GAP = 3;

/* Full strings so NativeWind can see every class at build time. The 4+ band
 * takes the accent; levels 1-3 stay ink. */
const LEVEL_CLASS = [
  'bg-foreground/10',
  'bg-foreground/25',
  'bg-foreground/40',
  'bg-foreground/60',
  'bg-pop',
] as const;

export function NoteHistory({
  days,
  current,
  best,
}: {
  days: DayCounts;
  current: number;
  best: number;
}) {
  const weeks = React.useMemo(() => heatmapWeeks(days, new Date()), [days]);
  const labels = React.useMemo(() => monthLabels(weeks), [weeks]);
  const contentWidth = weeks.length * (CELL + GAP) - GAP;

  const scrollRef = React.useRef<ScrollView | null>(null);
  const didScroll = React.useRef(false);
  const scrollX = React.useRef(new Animated.Value(0)).current;
  const [trackW, setTrackW] = React.useState(0);

  /* Start at today once, then leave the position alone: the screen refreshes
   * every five seconds and must not pull the strip out of the person's hands. */
  const onContentSizeChange = React.useCallback(() => {
    if (didScroll.current) return;
    didScroll.current = true;
    scrollRef.current?.scrollToEnd({ animated: false });
  }, []);

  const ratio = trackW > 0 ? Math.min(1, trackW / contentWidth) : 1;
  const thumbW = trackW * ratio;
  const maxScroll = Math.max(0, contentWidth - trackW);
  const thumbLeft = scrollX.interpolate({
    inputRange: [0, Math.max(1, maxScroll)],
    outputRange: [0, Math.max(0, trackW - thumbW)],
    extrapolate: 'clamp',
  });

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={`Note activity over the last 12 months. Current streak ${current} days, best ${best} days. Darkest cells are 4 or more notes.`}
      className="rounded-lg border border-border p-3">
      <View className="mb-2 flex-row items-center justify-between">
        <Text className="font-mono-md text-[9px] uppercase tracking-label text-muted-foreground">
          Last 12 months
        </Text>
        <View className="flex-row items-baseline">
          <Text className="font-mono-md text-[12px] text-pop">{current}d</Text>
          <Text className="ml-1 font-mono-md text-[9px] uppercase tracking-label text-muted-foreground">
            streak
          </Text>
          <Text className="ml-[11px] font-mono-md text-[8px] uppercase tracking-label text-muted-foreground">
            best
          </Text>
          <Text className="ml-1 font-mono text-[8px] text-foreground">{best}d</Text>
        </View>
      </View>

      <View className="flex-row gap-1.5">
        <View style={{ width: RAIL_W, paddingTop: MONTH_H + MONTH_GAP }} className="gap-0.5">
          {WEEKDAY_LABELS.map((label, i) => (
            <View key={i} className="h-[9px] justify-center">
              {label ? (
                <Text className="text-[8px] leading-[9px] text-muted-foreground">{label}</Text>
              ) : null}
            </View>
          ))}
        </View>

        <ScrollView
          ref={scrollRef}
          horizontal
          className="flex-1"
          showsHorizontalScrollIndicator={false}
          onContentSizeChange={onContentSizeChange}
          onScroll={Animated.event([{ nativeEvent: { contentOffset: { x: scrollX } } }], {
            useNativeDriver: false,
          })}
          scrollEventThrottle={16}
          nestedScrollEnabled>
          <View style={{ width: contentWidth }}>
            <View style={{ height: MONTH_H, marginBottom: MONTH_GAP }}>
              {labels.map((label) => (
                <Text
                  key={label.index}
                  style={{ position: 'absolute', left: label.index * (CELL + GAP) }}
                  className="text-[8px] uppercase tracking-[0.5px] text-muted-foreground">
                  {label.label}
                </Text>
              ))}
            </View>

            <View className="flex-row gap-0.5">
              {weeks.map((week, w) => (
                <View key={w} className="gap-0.5">
                  {week.cells.map((cell, d) =>
                    cell ? (
                      <View
                        key={d}
                        className={cn(
                          'h-[9px] w-[9px] rounded-sm',
                          LEVEL_CLASS[levelOf(cell.count)]
                        )}
                      />
                    ) : (
                      <View key={d} className="h-[9px] w-[9px]" />
                    )
                  )}
                </View>
              ))}
            </View>
          </View>
        </ScrollView>
      </View>

      <View className="mt-2 flex-row" style={{ paddingLeft: RAIL_W + RAIL_GAP }}>
        <View
          className="h-0.5 flex-1 rounded-full bg-foreground/10"
          onLayout={(event) => setTrackW(event.nativeEvent.layout.width)}>
          {trackW > 0 ? (
            <Animated.View
              className="absolute h-0.5 rounded-full bg-pop"
              style={{ width: thumbW, left: thumbLeft }}
            />
          ) : null}
        </View>
      </View>

      <View className="mt-2 flex-row items-center justify-end gap-1">
        <Text className="text-[7px] uppercase tracking-wide text-muted-foreground">less</Text>
        {LEVEL_CLASS.map((level, i) => (
          <View key={i} className={cn('h-[7px] w-[7px] rounded-sm', level)} />
        ))}
        <Text className="text-[7px] uppercase tracking-wide text-muted-foreground">more</Text>
      </View>
    </View>
  );
}
