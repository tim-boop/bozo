import { Text } from '~/components/ui/text';
import { NAV } from '~/lib/nav-colors';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { useColorScheme } from 'nativewind';
import * as React from 'react';
import { Pressable, View } from 'react-native';
import Animated, {
  FadeIn,
  FadeOut,
  LinearTransition,
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/* The dock: four icons on a floating card, and only the current one says its
 * name. */
export function TabDock({ state, descriptors, navigation }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const { colorScheme } = useColorScheme();
  const c = colorScheme === 'dark' ? NAV.dark : NAV.light;

  return (
    <View
      pointerEvents="box-none"
      style={{ paddingBottom: Math.max(insets.bottom, 10) }}
      className="absolute inset-x-0 bottom-0 items-center">
      <View className="flex-row items-center gap-1 rounded-dock border border-border bg-card p-1.5">
        {state.routes.map((route, index) => {
          if (route.name === 'oauth2redirect') return null;
          const { options } = descriptors[route.key];
          const label =
            typeof options.tabBarLabel === 'string'
              ? options.tabBarLabel
              : (options.title ?? route.name);

          return (
            <DockTab
              key={route.key}
              focused={state.index === index}
              label={label}
              icon={options.tabBarIcon?.({
                focused: state.index === index,
                color: state.index === index ? c.fg : c.muted,
                size: 20,
              })}
              onPress={() => {
                const event = navigation.emit({
                  type: 'tabPress',
                  target: route.key,
                  canPreventDefault: true,
                });
                if (state.index !== index && !event.defaultPrevented) {
                  navigation.navigate(route.name);
                }
              }}
              onLongPress={() => navigation.emit({ type: 'tabLongPress', target: route.key })}
            />
          );
        })}
      </View>
    </View>
  );
}

function DockTab({
  focused,
  label,
  icon,
  onPress,
  onLongPress,
}: {
  focused: boolean;
  label: string;
  icon: React.ReactNode;
  onPress: () => void;
  onLongPress: () => void;
}) {
  const reduce = useReducedMotion();
  const bump = useSharedValue(1);
  const iconScale = useSharedValue(focused ? 1 : 0.94);

  React.useEffect(() => {
    if (reduce) {
      bump.value = 1;
      iconScale.value = 1;
      return;
    }
    if (focused) {
      bump.value = withSequence(
        withTiming(0.94, { duration: 35 }),
        withSpring(1, { damping: 11, stiffness: 380, mass: 0.45 })
      );
      iconScale.value = withSequence(
        withTiming(1.2, { duration: 60 }),
        withSpring(1, { damping: 10, stiffness: 360, mass: 0.45 })
      );
    } else {
      iconScale.value = withSpring(0.94, { damping: 16, stiffness: 300 });
    }
  }, [bump, focused, iconScale, reduce]);

  const tabStyle = useAnimatedStyle(() => ({
    transform: [{ scale: bump.value }],
  }));
  const iconStyle = useAnimatedStyle(() => ({
    transform: [{ scale: iconScale.value }],
  }));

  return (
    <Animated.View
      layout={LinearTransition.springify()
        .damping(18)
        .stiffness(320)
        .mass(0.55)
        .reduceMotion(ReduceMotion.System)}
      style={tabStyle}>
      <Pressable
        accessibilityRole="tab"
        accessibilityState={focused ? { selected: true } : {}}
        accessibilityLabel={label}
        onPress={onPress}
        onLongPress={onLongPress}
        className={
          focused
            ? 'h-11 flex-row items-center gap-2 rounded-md border border-border bg-secondary px-3'
            : 'h-11 w-11 items-center justify-center rounded-md'
        }>
        <Animated.View style={iconStyle}>{icon}</Animated.View>
        {focused ? (
          <Animated.View
            entering={FadeIn.duration(75).reduceMotion(ReduceMotion.System)}
            exiting={FadeOut.duration(45).reduceMotion(ReduceMotion.System)}>
            <Text className="font-sans-md text-xs text-foreground">{label}</Text>
          </Animated.View>
        ) : null}
      </Pressable>
    </Animated.View>
  );
}
