import { Screen } from '~/components/screen';
import { Icon } from '~/components/ui/icon';
import { Input } from '~/components/ui/input';
import { Switch } from '~/components/ui/switch';
import { Text } from '~/components/ui/text';
import type { SlotCalendar } from '~/src/calendar/catalog';
import { providerLabel, type Provider } from '~/src/calendar/providers';
import type { Account } from '~/src/store/accounts';
import type { SlotConfig } from '~/src/store/settings';
import { useDevice } from '~/src/state/device';
import { useRouter } from 'expo-router';
import { Check } from 'lucide-react-native';
import * as React from 'react';
import { Pressable, View } from 'react-native';

/* The spine labels, and which calendars feed each. Accounts live in Settings;
 * this screen only spends them. */
export default function SlotsScreen() {
  const { settings, updateSlot, calendars, accounts } = useDevice();
  const router = useRouter();
  const [renaming, setRenaming] = React.useState<number | null>(null);

  const slots = settings.slots;
  const revoked = accounts.filter((a) => a.authError);
  const assigned = new Set(slots.flatMap((s) => s.calendarIds)).size;
  const sub =
    calendars.length === 0
      ? 'No calendars yet. Sign in under Settings, Calendars.'
      : revoked.length > 0
        ? `${assigned} ${assigned === 1 ? 'calendar' : 'calendars'} updating; ${revoked.length} ${
            revoked.length === 1 ? 'account needs' : 'accounts need'
          } sign-in.`
        : `${assigned} ${assigned === 1 ? 'calendar' : 'calendars'} updating.`;

  return (
    <Screen title="Slots" sub={sub}>
      <View className="gap-3 px-[18px]">
        {slots.map((slot, i) => (
          <SlotCard
            key={i}
            index={i}
            slot={slot}
            calendars={calendars}
            accounts={accounts}
            renaming={renaming === i}
            onRename={() => setRenaming(renaming === i ? null : i)}
            onSignIn={(provider) => router.push(`/settings/accounts/${provider}`)}
            onChange={(patch) => updateSlot(i, patch)}
          />
        ))}
      </View>
    </Screen>
  );
}

function SlotCard({
  index,
  slot,
  calendars,
  accounts,
  renaming,
  onRename,
  onSignIn,
  onChange,
}: {
  index: number;
  slot: SlotConfig;
  calendars: SlotCalendar[];
  accounts: Account[];
  renaming: boolean;
  onRename: () => void;
  onSignIn: (provider: Provider) => void;
  onChange: (patch: Partial<SlotConfig>) => void;
}) {
  const slotCalendars = calendars.filter((c) => slot.calendarIds.includes(c.id));
  const revoked = new Set(accounts.filter((a) => a.authError).map((a) => `${a.provider}:${a.id}`));

  const toggleCalendar = (id: string) => {
    const has = slot.calendarIds.includes(id);
    onChange({
      calendarIds: has ? slot.calendarIds.filter((x) => x !== id) : [...slot.calendarIds, id],
    });
  };

  return (
    <View className="overflow-hidden rounded-lg border border-border bg-card">
      <View className="flex-row items-center gap-2 border-b border-border px-3 py-2.5">
        <Pressable
          onPress={onRename}
          accessibilityRole="button"
          accessibilityLabel={`Rename ${slot.name}`}
          className="min-w-0 flex-1">
          <Text className="font-sans-md text-base text-foreground">{slot.name}</Text>
        </Pressable>
        <Text className="font-mono text-xs text-dim">
          {slotCalendars.length} {slotCalendars.length === 1 ? 'calendar' : 'calendars'}
        </Text>
        <Switch checked={slot.enabled} onCheckedChange={(enabled) => onChange({ enabled })} />
      </View>

      {renaming ? (
        <View className="border-b border-border px-3 py-2">
          <Input
            value={slot.name}
            onChangeText={(name) => onChange({ name })}
            placeholder="Slot name"
            autoFocus
            className="h-9 rounded-md border-border bg-background font-sans text-sm text-foreground"
          />
        </View>
      ) : null}

      {calendars.length === 0 ? (
        <Text className="px-3 py-3 font-sans text-xs leading-5 text-dim">
          No calendars yet. Sign an account in under Settings, Calendars.
        </Text>
      ) : (
        calendars.map((c) => {
          const checked = slot.calendarIds.includes(c.id);
          const needsSignIn = revoked.has(`${c.provider}:${c.accountId}`);
          const sourceLabel = `${providerLabel(c.provider)} · ${c.source}`;
          return (
            <Pressable
              key={c.id}
              onPress={() => toggleCalendar(c.id)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked }}
              accessibilityLabel={`${c.title}, ${sourceLabel}`}
              className="flex-row items-center gap-2.5 border-b border-border px-3 py-2 last:border-b-0">
              <View
                className={
                  checked
                    ? 'h-[15px] w-[15px] items-center justify-center rounded-[3px] bg-pop'
                    : 'h-[15px] w-[15px] items-center justify-center rounded-[3px] border border-border bg-secondary'
                }>
                {checked ? <Icon as={Check} size={9} className="text-pop-foreground" /> : null}
              </View>
              <View className="min-w-0 flex-1">
                <Text className="font-sans-md text-[12.5px] text-foreground">{c.title}</Text>
                <Text
                  numberOfLines={2}
                  className={
                    needsSignIn
                      ? 'mt-0.5 font-sans text-xs text-muted-foreground'
                      : 'mt-0.5 font-mono text-xs text-dim'
                  }>
                  {needsSignIn ? `${sourceLabel} · Sign-in needed; updates stopped` : sourceLabel}
                </Text>
              </View>
              {needsSignIn ? (
                <Pressable accessibilityRole="button" onPress={() => onSignIn(c.provider)}>
                  <Text className="font-sans text-xs text-pop underline">Sign in</Text>
                </Pressable>
              ) : null}
            </Pressable>
          );
        })
      )}
    </View>
  );
}
