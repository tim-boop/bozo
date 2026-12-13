import { Platform, Pressable } from 'react-native';
import Animated from 'react-native-reanimated';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/**
 * This component is used to wrap animated views that should only be animated on native.
 * @param props - The props for the animated view.
 * @returns The animated view if the platform is native, otherwise the children.
 * @example
 * <NativeOnlyAnimatedView entering={FadeIn} exiting={FadeOut}>
 *   <Text>I am only animated on native</Text>
 * </NativeOnlyAnimatedView>
 */
/* LOCAL FIX (not upstream): the registry version types its ref as
 * `RefAttributes<typeof Animated.View>` - the component CLASS rather than its
 * instance - which fails variance under the installed reanimated. `ComponentRef`
 * is the correct idiom. Re-apply this if you re-add the component from the
 * registry with --overwrite. */
function NativeOnlyAnimatedView(
  props:
    | (React.ComponentProps<typeof Animated.View> &
        React.RefAttributes<React.ComponentRef<typeof Animated.View>> & { as?: 'View' })
    | (React.ComponentProps<typeof AnimatedPressable> &
        React.RefAttributes<React.ComponentRef<typeof AnimatedPressable>> & { as: 'Pressable' })
) {
  if (Platform.OS === 'web') {
    return <>{props.children as React.ReactNode}</>;
  } else {
    if (props.as === 'Pressable') {
      return <AnimatedPressable {...props} />;
    }
    return <Animated.View {...props} />;
  }
}

export { NativeOnlyAnimatedView };
