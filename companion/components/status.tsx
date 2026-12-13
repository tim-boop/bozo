import { cn } from '~/lib/utils';
import { Text } from '~/components/ui/text';
import * as React from 'react';
import { View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

/* A state written as a phrase, with a dot at most. `none` is a hollow dot for
 * "not seen yet", which is a state rather than a fault. */
export function Status({
  tone = 'idle',
  children,
  className,
}: {
  tone?: 'idle' | 'ok' | 'warn' | 'none';
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <View className={cn('shrink-0 flex-row items-center gap-2', className)}>
      <StatusDot tone={tone} />
      <Text
        className={cn(
          'font-sans text-xs leading-4',
          tone === 'ok' && 'text-success',
          tone === 'warn' && 'text-destructive',
          (tone === 'idle' || tone === 'none') && 'text-muted-foreground'
        )}>
        {children}
      </Text>
    </View>
  );
}

/* A single ring on a state change. It is not a loop: a sleeping board should not
 * pulse at the reader all evening. */
function StatusDot({ tone }: { tone: 'idle' | 'ok' | 'warn' | 'none' }) {
  const reduce = useReducedMotion();
  const scale = useSharedValue(1);
  const opacity = useSharedValue(0);

  React.useEffect(() => {
    if (reduce || (tone !== 'ok' && tone !== 'warn')) {
      opacity.value = 0;
      scale.value = 1;
      return;
    }
    opacity.value = withSequence(
      withTiming(0.35, { duration: 45 }),
      withTiming(0, { duration: 130 })
    );
    scale.value = withSequence(withTiming(1.8, { duration: 90 }), withTiming(1, { duration: 100 }));
  }, [opacity, reduce, scale, tone]);

  const ringStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ scale: scale.value }],
  }));

  return (
    <View className="h-1.5 w-1.5 items-center justify-center">
      {tone === 'ok' || tone === 'warn' ? (
        <Animated.View
          style={ringStyle}
          className={cn(
            'absolute h-1.5 w-1.5 rounded-full',
            tone === 'ok' ? 'bg-success' : 'bg-destructive'
          )}
        />
      ) : null}
      <View
        className={cn(
          'h-1.5 w-1.5 rounded-full',
          tone === 'ok' && 'bg-success',
          tone === 'warn' && 'bg-destructive',
          tone === 'idle' && 'bg-dim',
          tone === 'none' && 'border border-dim bg-transparent'
        )}
      />
    </View>
  );
}
