import { Screen } from '~/components/screen';
import { Status } from '~/components/status';
import { Text } from '~/components/ui/text';
import { ACCENTS, useAccent } from '~/lib/accent';
import { NAV } from '~/lib/nav-colors';
import { useDevice } from '~/src/state/device';
import * as React from 'react';
import { Pressable, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

export default function AppearanceScreen() {
  const { accent, setAccent } = useAccent();
  const { settings, update } = useDevice();
  const theme = settings.theme;

  return (
    <Screen title="Appearance" sub="Ink is the default. Paper is the same layout on white." back>
      <View className="gap-3 px-[18px]">
        <View className="flex-row gap-2">
          <FinishCard
            label="Paper"
            detail="Warm white, ink"
            mode="light"
            selected={theme === 'light'}
            onPress={() => update({ theme: 'light' })}
          />
          <FinishCard
            label="Ink"
            detail="True black, ivory"
            mode="dark"
            selected={theme === 'dark'}
            onPress={() => update({ theme: 'dark' })}
          />
        </View>

        <View className="mt-1 flex-row items-baseline justify-between">
          <Text className="font-sans-sb text-xs text-muted-foreground">Signal colour</Text>
          <Text className="font-sans text-xs text-dim">{accent.name}</Text>
        </View>

        <View className="rounded-lg border border-border bg-card px-3 pb-3 pt-4">
          <View className="flex-row justify-between">
            {ACCENTS.map((a) => (
              <AccentSwatch
                key={a.id}
                accent={a}
                selected={a.id === accent.id}
                onPress={() => setAccent(a)}
              />
            ))}
          </View>
          <Text className="mt-3 font-sans text-xs leading-5 text-dim">
            The date, heatmap, battery meter, switches and shelf light follow this colour. It is
            remembered on this phone.
          </Text>
        </View>

        <View className="mt-1 flex-row items-baseline justify-between">
          <Text className="font-sans-sb text-xs text-muted-foreground">Live sample</Text>
          <Text className="font-mono text-[10.5px] text-dim">23 Nov</Text>
        </View>
        <View className="rounded-lg border border-border bg-card px-3 py-3">
          <View className="flex-row items-end justify-between">
            <View>
              <Text className="font-display text-[13px] italic text-pop">Monday</Text>
              <Text className="font-display text-[28px] leading-[30px] text-foreground">
                23 Nov
              </Text>
            </View>
            <Status tone="idle">
              Asleep until <Text className="font-mono text-xs">1:28p</Text>
            </Status>
          </View>
          <View className="mt-3 flex-row items-center gap-2">
            <Text className="font-sans text-xs text-muted-foreground">Battery</Text>
            <View className="flex-1 flex-row gap-0.5">
              {Array.from({ length: 10 }, (_, i) => (
                <View
                  key={i}
                  className={
                    i < 5
                      ? 'h-2 flex-1 rounded-[1px] bg-pop'
                      : 'h-2 flex-1 rounded-[1px] bg-secondary'
                  }
                />
              ))}
            </View>
            <Text className="font-mono text-xs text-foreground">51%</Text>
          </View>
          <View className="mt-3 flex-row gap-0.5">
            {[0, 1, 2, 3, 4, 3, 2, 1, 0, 1, 2, 3, 4, 3, 2, 1, 0].map((level, i) => (
              <View
                key={i}
                className={
                  level === 0
                    ? 'h-3 flex-1 rounded-[2px] bg-heat-0'
                    : level === 1
                      ? 'h-3 flex-1 rounded-[2px] bg-heat-1'
                      : level === 2
                        ? 'h-3 flex-1 rounded-[2px] bg-heat-2'
                        : level === 3
                          ? 'h-3 flex-1 rounded-[2px] bg-heat-3'
                          : 'h-3 flex-1 rounded-[2px] bg-heat-4'
                }
              />
            ))}
          </View>
        </View>
      </View>
    </Screen>
  );
}

function AccentSwatch({
  accent,
  selected,
  onPress,
}: {
  accent: (typeof ACCENTS)[number];
  selected: boolean;
  onPress: () => void;
}) {
  const reduce = useReducedMotion();
  const scale = useSharedValue(1);

  React.useEffect(() => {
    if (!selected || reduce) {
      scale.value = 1;
      return;
    }
    scale.value = withSequence(
      withTiming(1.14, { duration: 60 }),
      withSpring(1, { damping: 10, stiffness: 360, mass: 0.45 })
    );
  }, [reduce, scale, selected]);

  const style = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  return (
    <Animated.View style={style}>
      <Pressable
        onPress={onPress}
        accessibilityRole="radio"
        accessibilityState={{ checked: selected }}
        accessibilityLabel={accent.name}
        className="items-center gap-2">
        <View
          className={
            selected
              ? 'h-10 w-10 items-center justify-center rounded-full border-2 border-foreground'
              : 'h-10 w-10 items-center justify-center rounded-full border border-border'
          }>
          <View className="h-7 w-7 rounded-full" style={{ backgroundColor: accent.swatch }} />
        </View>
        <Text
          className={
            selected ? 'font-sans-md text-xs text-foreground' : 'font-sans text-xs text-dim'
          }>
          {accent.name}
        </Text>
      </Pressable>
    </Animated.View>
  );
}

function FinishCard({
  label,
  detail,
  mode,
  selected,
  onPress,
}: {
  label: string;
  detail: string;
  mode: 'light' | 'dark';
  selected: boolean;
  onPress: () => void;
}) {
  const c = mode === 'dark' ? NAV.dark : NAV.light;
  const { accent } = useAccent();

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={`${label}: ${detail}`}
      className="flex-1 overflow-hidden rounded-lg border bg-card"
      style={{
        borderColor: selected ? accent.swatch : c.border,
        borderWidth: selected ? 1.5 : 1,
      }}>
      <View style={{ backgroundColor: c.bg }} className="h-[62px] justify-center px-3">
        <Text
          style={{ color: accent.swatch }}
          className="font-display text-[12px] italic leading-4">
          Monday
        </Text>
        <Text style={{ color: c.fg }} className="font-display text-[22px] leading-6">
          23 Nov
        </Text>
        <View style={{ backgroundColor: accent.swatch }} className="mt-1 h-0.5 w-7" />
      </View>
      <View className="gap-0.5 border-t border-border px-3 py-2">
        <Text className="font-sans-md text-xs text-foreground">{label}</Text>
        <Text className="font-sans text-xs text-dim">{detail}</Text>
      </View>
    </Pressable>
  );
}
