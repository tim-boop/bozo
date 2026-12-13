import { HatchedHeading } from '~/components/hatched-heading';
import { Wordmark } from '~/components/wordmark';
import { Icon } from '~/components/ui/icon';
import { Text } from '~/components/ui/text';
import { useAccent } from '~/lib/accent';
import { cn } from '~/lib/utils';
import { useFocusEffect, useRouter } from 'expo-router';
import { ChevronLeft } from 'lucide-react-native';
import * as React from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/* Page chrome. Today opens with the drawn bozo wordmark; every other page opens
 * with its name in the same hatched mono at 34px. Today's subhead is the date. */
export function Screen({
  title,
  sub,
  titleElement,
  today,
  children,
  refreshing,
  onRefresh,
  back,
  backLabel,
  backTo,
}: {
  title: string;
  /* A real fact, not a slogan: "3 notes today, the latest at 8:52a." */
  sub?: string;
  /* Replaces the header with a mode bar (the Notes selection bar). */
  titleElement?: React.ReactNode;
  /* Today's header is the drawn bozo wordmark; every other page uses its name. */
  today?: boolean;
  children: React.ReactNode;
  refreshing?: boolean;
  onRefresh?: () => void | Promise<unknown>;
  /* The one pushed-screen affordance: the stack header stays hidden so a title is
   * never said twice, and Android's hardware back is the only other way out. */
  back?: boolean;
  /* What the back row calls the place it returns to, and where to go when there
   * is no stack to pop (a deep link). */
  backLabel?: string;
  backTo?: string;
}) {
  const insets = useSafeAreaInsets();
  const { accent } = useAccent();
  const router = useRouter();
  const reduce = useReducedMotion();
  const progress = useSharedValue(back ? 1 : 0);

  useFocusEffect(
    React.useCallback(() => {
      if (back) return;
      if (reduce) {
        progress.value = 1;
        return;
      }
      progress.value = 0;
      progress.value = withTiming(1, {
        duration: 160,
        easing: Easing.out(Easing.cubic),
      });
      return () => {
        progress.value = 0;
      };
    }, [back, progress, reduce])
  );

  const pageStyle = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ translateY: (1 - progress.value) * 10 }],
  }));

  return (
    <ScrollView
      className="flex-1 bg-background"
      contentContainerStyle={{ paddingTop: insets.top + 18, paddingBottom: 112 + insets.bottom }}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        onRefresh ? (
          <RefreshControl
            refreshing={refreshing ?? false}
            onRefresh={() => void onRefresh()}
            colors={[accent.swatch]}
            tintColor={accent.swatch}
            progressViewOffset={insets.top}
          />
        ) : undefined
      }
      showsVerticalScrollIndicator={false}>
      <Animated.View style={pageStyle}>
        <View className="px-[18px]">
          {back ? (
            <Pressable
              onPress={() =>
                router.canGoBack() ? router.back() : router.replace(backTo ?? '/settings')
              }
              accessibilityRole="button"
              accessibilityLabel={`Back to ${backLabel ?? 'settings'}`}
              className="-ml-1 mb-2 flex-row items-center gap-1 self-start py-1 pr-3">
              <Icon as={ChevronLeft} size={13} className="text-muted-foreground" />
              <Text className="font-sans-md text-xs text-muted-foreground">
                {backLabel ?? 'Settings'}
              </Text>
            </Pressable>
          ) : null}

          {titleElement ? (
            <View accessibilityRole="header" accessibilityLabel={title} className="min-w-0">
              {titleElement}
            </View>
          ) : (
            <View>
              <View accessibilityRole="header" accessibilityLabel={title}>
                {today ? <Wordmark height={72} /> : <HatchedHeading word={title} fontSize={34} />}
              </View>
              {sub ? (
                <Text className="mt-1 font-sans text-sm leading-[18px] text-muted-foreground">
                  {sub}
                </Text>
              ) : null}
            </View>
          )}
        </View>
        <View className="mt-4 gap-3">{children}</View>
      </Animated.View>
    </ScrollView>
  );
}

/* The small heading over a group of rows. */
export function SectionLabel({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <Text className={cn('font-sans-sb text-xs text-muted-foreground', className)}>{children}</Text>
  );
}

export function Section({
  label,
  children,
  className,
}: {
  label?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <View className={cn('gap-2 px-[18px]', className)}>
      {label ? <SectionLabel>{label}</SectionLabel> : null}
      {children}
    </View>
  );
}
