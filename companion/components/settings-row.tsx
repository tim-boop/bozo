import { Icon } from '~/components/ui/icon';
import { Text } from '~/components/ui/text';
import { cn } from '~/lib/utils';
import { ChevronRight } from 'lucide-react-native';
import * as React from 'react';
import { Pressable, View } from 'react-native';

/* One settings area as one tappable line: what it is on the left, what it is set
 * to on the right. Composed rather than installed - the registry has no list row,
 * and this is the one shape six screens were about to hand-draw.
 *
 * `fault` uses the pop, and only for a state the device cannot express itself
 * (STYLE.md §3): a revoked account, a missing model, a throttled link. It is not
 * an emphasis style. */
export function SettingsRow({
  title,
  value,
  fault,
  divider,
  onPress,
}: {
  title: string;
  value: string;
  fault?: boolean;
  /* True for every row but the first: the divider belongs to the row that follows
   * it, so a card of rows needs no knowledge of how many it holds. */
  divider?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${title}: ${value}`}
      className={cn(
        'flex-row items-center gap-3 px-4 py-3',
        divider && 'border-t border-border'
      )}>
      <View className="flex-1">
        <Text className="font-mono-md text-sm text-foreground">{title}</Text>
      </View>
      <Text
        numberOfLines={1}
        className={cn(
          'max-w-[60%] font-mono text-xs',
          fault ? 'text-pop' : 'text-muted-foreground'
        )}>
        {value}
      </Text>
      <Icon as={ChevronRight} size={15} className="text-muted-foreground" />
    </Pressable>
  );
}
