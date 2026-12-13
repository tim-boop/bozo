import { Icon } from '~/components/ui/icon';
import { Text } from '~/components/ui/text';
import { cn } from '~/lib/utils';
import { ChevronRight } from 'lucide-react-native';
import * as React from 'react';
import { Pressable, View } from 'react-native';

/* One settings area as one tappable line. `fault` marks a state that needs a
 * decision, never emphasis. */
export function SettingsRow({
  title,
  description,
  value,
  icon,
  fault,
  divider,
  onPress,
}: {
  title: string;
  description?: string;
  value: string;
  icon?: React.ReactNode;
  fault?: boolean;
  divider?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${title}: ${value}`}
      className={cn(
        'min-h-[54px] flex-row items-center gap-2.5 px-3 py-2',
        divider && 'border-t border-border'
      )}>
      {icon ? (
        <View className="h-[29px] w-[29px] items-center justify-center rounded-md border border-border bg-secondary">
          {icon}
        </View>
      ) : null}
      <View className="min-w-0 flex-1">
        <Text className="font-sans-md text-sm text-foreground">{title}</Text>
        {description ? (
          <Text className="mt-0.5 font-sans text-xs text-dim">{description}</Text>
        ) : null}
      </View>
      <Text
        numberOfLines={1}
        className={cn(
          'max-w-[126px] font-sans text-xs',
          fault ? 'text-destructive' : 'text-muted-foreground'
        )}>
        {value}
      </Text>
      <Icon as={ChevronRight} size={13} className="text-dim" />
    </Pressable>
  );
}
