import { Text } from '~/components/ui/text';
import { HEAT_RANGES, dayKey, heatGrid, heatLevel, type HeatRange } from '~/lib/notes-history';
import { cn } from '~/lib/utils';
import * as React from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import Animated, { FadeIn, ReduceMotion } from 'react-native-reanimated';

const HEAT_BG = ['bg-heat-0', 'bg-heat-1', 'bg-heat-2', 'bg-heat-3', 'bg-heat-4'] as const;

/* The notes graph: a week is a strip, a month is a calendar, and three months
 * or more are week columns. */
export function NotesHeatmap({
  counts,
  streak,
  best,
}: {
  counts: Map<string, number>;
  streak: number;
  best: number;
}) {
  const [range, setRange] = React.useState<HeatRange>('6m');
  const scroll = React.useRef<ScrollView>(null);
  const grid = React.useMemo(() => heatGrid(range), [range]);
  const conf = HEAT_RANGES.find((r) => r.id === range) ?? HEAT_RANGES[3];

  const days = grid.flat ?? grid.columns.flat();
  const max = Math.max(1, ...days.map((day) => (day ? (counts.get(dayKeyOf(day)) ?? 0) : 0)));
  const active = days.filter((day) => day && (counts.get(dayKeyOf(day)) ?? 0) > 0).length;

  React.useEffect(() => {
    if (range !== '12m') return;
    const timer = setTimeout(() => scroll.current?.scrollToEnd({ animated: false }), 30);
    return () => clearTimeout(timer);
  }, [range]);

  return (
    <View className="rounded-lg border border-border bg-card px-3 pb-2.5 pt-2.5">
      <View className="flex-row items-center justify-between gap-2">
        <Text className="font-sans-md text-sm text-muted-foreground">{conf.title}</Text>
        <View className="flex-row gap-0.5 rounded-sm border border-border bg-secondary p-0.5">
          {HEAT_RANGES.map((r) => (
            <Pressable
              key={r.id}
              accessibilityRole="button"
              accessibilityState={range === r.id ? { selected: true } : {}}
              accessibilityLabel={`Show ${r.title.toLowerCase()}`}
              hitSlop={4}
              onPress={() => setRange(r.id)}
              className={cn(
                'rounded-[3px] px-1.5 py-1',
                range === r.id ? 'bg-foreground' : 'bg-transparent'
              )}>
              <Text
                className={cn(
                  'font-mono text-xs',
                  range === r.id ? 'text-background' : 'text-dim'
                )}>
                {r.label}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>

      <Animated.View
        key={range}
        entering={FadeIn.duration(90).reduceMotion(ReduceMotion.System)}
        className="mt-2"
        accessible
        accessibilityRole="image"
        accessibilityLabel={`${conf.title}: ${active} days with notes. Current streak ${streak}, best run ${best}.`}>
        {range === '1w' ? (
          <View className="items-center">
            <View className="flex-row" style={{ gap: grid.gap }}>
              {grid.labels.map((label, i) => (
                <Text
                  key={i}
                  style={{ width: grid.cell }}
                  className="text-center font-sans text-[10px] text-dim">
                  {label}
                </Text>
              ))}
            </View>
            <View className="mt-1 flex-row" style={{ gap: grid.gap }}>
              {grid.flat?.map((day, i) => (
                <Cell key={i} day={day} counts={counts} max={max} cell={grid.cell} />
              ))}
            </View>
          </View>
        ) : range === '1m' ? (
          <View className="items-center">
            <View className="flex-row" style={{ gap: grid.gap }}>
              {grid.labels.map((label, i) => (
                <Text
                  key={i}
                  style={{ width: grid.cell }}
                  className="text-center font-sans text-[10px] text-dim">
                  {label}
                </Text>
              ))}
            </View>
            <View className="mt-1" style={{ gap: grid.gap }}>
              {grid.columns.map((week, row) => (
                <View key={row} className="flex-row" style={{ gap: grid.gap }}>
                  {week.map((day, i) => (
                    <Cell key={i} day={day} counts={counts} max={max} cell={grid.cell} />
                  ))}
                </View>
              ))}
            </View>
          </View>
        ) : (
          <ScrollView
            ref={scroll}
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ flexGrow: 1, justifyContent: 'center' }}
            onContentSizeChange={() => {
              if (range === '12m') scroll.current?.scrollToEnd({ animated: false });
            }}>
            <View>
              <View style={{ width: grid.width, height: 14 }}>
                {grid.months.map((m) => (
                  <Text
                    key={`${m.label}-${m.index}`}
                    style={{ position: 'absolute', left: m.index * (grid.cell + grid.gap) }}
                    className="font-sans text-[10px] text-dim">
                    {m.label}
                  </Text>
                ))}
              </View>
              <View className="mt-1 flex-row" style={{ gap: grid.gap }}>
                {grid.columns.map((week, col) => (
                  <View key={col} style={{ gap: grid.gap }}>
                    {week.map((day, row) => (
                      <Cell key={row} day={day} counts={counts} max={max} cell={grid.cell} />
                    ))}
                  </View>
                ))}
              </View>
            </View>
          </ScrollView>
        )}
      </Animated.View>

      <View className="mt-2 flex-row items-center justify-end gap-1.5">
        <Text className="font-sans text-xs text-dim">Less</Text>
        <View className="flex-row gap-0.5">
          {HEAT_BG.map((bg) => (
            <View key={bg} className={cn('h-[7px] w-[7px] rounded-[2px]', bg)} />
          ))}
        </View>
        <Text className="font-sans text-xs text-dim">More</Text>
      </View>
    </View>
  );
}

function Cell({
  day,
  counts,
  max,
  cell,
}: {
  day: Date | null;
  counts: Map<string, number>;
  max: number;
  cell: number;
}) {
  if (!day) return <View style={{ width: cell, height: cell }} />;
  const count = counts.get(dayKeyOf(day)) ?? 0;
  const level = heatLevel(count, max);
  return (
    <View style={{ width: cell, height: cell }} className={cn('rounded-[2px]', HEAT_BG[level])} />
  );
}

function dayKeyOf(d: Date): string {
  return dayKey(d);
}
