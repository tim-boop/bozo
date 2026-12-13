import { cn } from '~/lib/utils';
import { useAccent } from '~/lib/accent';
import * as SwitchPrimitives from '@rn-primitives/switch';
import { Platform } from 'react-native';

/* The one control that carries the accent as a fill. The track is the accent at
 * a quarter strength; the thumb is the accent itself, matching Paper and Ink. */
function Switch({ className, ...props }: React.ComponentProps<typeof SwitchPrimitives.Root>) {
  const { accent } = useAccent();

  return (
    <SwitchPrimitives.Root
      className={cn(
        'h-[21px] w-9 shrink-0 flex-row items-center rounded-full border',
        props.checked ? 'border-pop' : 'border-border bg-secondary',
        props.disabled && 'opacity-50',
        className
      )}
      style={
        props.checked
          ? { backgroundColor: `${accent.swatch}40`, borderColor: accent.swatch }
          : undefined
      }
      {...props}>
      <SwitchPrimitives.Thumb
        className={cn(
          'size-[15px] rounded-full',
          props.checked ? 'translate-x-[17px] bg-pop' : 'translate-x-[2px] bg-dim'
        )}
      />
    </SwitchPrimitives.Root>
  );
}

export { Switch };
