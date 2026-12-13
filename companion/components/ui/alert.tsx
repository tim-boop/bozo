import { Icon } from '~/components/ui/icon';
import { Text, TextClassContext } from '~/components/ui/text';
import { cn } from '~/lib/utils';
import type { LucideIcon } from 'lucide-react-native';
import * as React from 'react';
import { View } from 'react-native';

function Alert({
  className,
  variant,
  children,
  icon,
  iconClassName,
  ...props
}: React.ComponentProps<typeof View> &
  React.RefAttributes<View> & {
    icon: LucideIcon;
    variant?: 'default' | 'destructive';
    iconClassName?: string;
  }) {
  return (
    <TextClassContext.Provider
      value={cn(
        'text-sm text-foreground',
        variant === 'destructive' && 'text-destructive',
        className
      )}>
      <View
        role="alert"
        className={cn(
          'bg-card border-border relative w-full rounded-lg border px-4 pb-2 pt-3.5',
          className
        )}
        {...props}>
        {/* LOCAL: explicit h-4 w-4. An absolutely-positioned View has no intrinsic
            size under Fabric, so the icon was clipped to a quadrant. */}
        <View className="absolute left-3.5 top-3 h-4 w-4 items-center justify-center">
          {/* LOCAL: size via the `size` PROP only. The registry version also
              passed `size-4`, which cssInterop turns into a 16px style box while
              the SVG keeps its 24-unit viewBox - the glyph is then drawn
              unscaled and clipped to a quadrant. Never pass both. */}
          <Icon
            as={icon}
            size={16}
            className={cn(variant === 'destructive' && 'text-destructive', iconClassName)}
          />
        </View>
        {children}
      </View>
    </TextClassContext.Provider>
  );
}

function AlertTitle({ className, ...props }: React.ComponentProps<typeof Text>) {
  return (
    <Text
      className={cn('mb-1 ml-0.5 min-h-4 pl-6 font-medium leading-none tracking-tight', className)}
      {...props}
    />
  );
}

function AlertDescription({ className, ...props }: React.ComponentProps<typeof Text>) {
  const textClass = React.useContext(TextClassContext);
  return (
    <Text
      className={cn(
        'text-muted-foreground ml-0.5 pb-1.5 pl-6 text-sm leading-relaxed',
        textClass?.includes('text-destructive') && 'text-destructive/90',
        className
      )}
      {...props}
    />
  );
}

export { Alert, AlertDescription, AlertTitle };
