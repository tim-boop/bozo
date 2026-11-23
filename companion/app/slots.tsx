import { Screen, Section, SectionLabel } from '~/components/screen';
import { Card } from '~/components/ui/card';
import { Checkbox } from '~/components/ui/checkbox';
import { Input } from '~/components/ui/input';
import { Label } from '~/components/ui/label';
import { Separator } from '~/components/ui/separator';
import { Switch } from '~/components/ui/switch';
import { Text } from '~/components/ui/text';
import type { SlotCalendar } from '~/src/calendar/catalog';
import type { SlotConfig } from '~/src/store/settings';
import { useDevice } from '~/src/state/device';
import { View } from 'react-native';

/* The two spine labels, and which calendars feed each. Accounts live in Settings;
 * this screen only spends them, so what feeds a slot is one screen away from
 * where a slot is shown. */
export default function SlotsScreen() {
  const { settings, updateSlot, calendars } = useDevice();

  return (
    <Screen title="Slots">
      {settings.slots.map((slot, i) => (
        <SlotCard
          key={i}
          index={i}
          slot={slot}
          calendars={calendars}
          onChange={(patch) => updateSlot(i, patch)}
        />
      ))}
    </Screen>
  );
}

function SlotCard({
  index,
  slot,
  calendars,
  onChange,
}: {
  index: number;
  slot: SlotConfig;
  calendars: SlotCalendar[];
  onChange: (patch: Partial<SlotConfig>) => void;
}) {
  const toggleCalendar = (id: string) => {
    const has = slot.calendarIds.includes(id);
    onChange({
      calendarIds: has ? slot.calendarIds.filter((x) => x !== id) : [...slot.calendarIds, id],
    });
  };

  return (
    <Section label={`Slot ${index + 1}`}>
      <Card className="gap-0 rounded-lg border border-border bg-card p-4">
        <View className="flex-row items-center justify-between">
          <Text className="font-mono-md text-base text-foreground">
            {slot.enabled ? slot.name : 'Not in use'}
          </Text>
          <Switch
            checked={slot.enabled}
            onCheckedChange={(enabled) => onChange({ enabled })}
          />
        </View>

        <Separator className="my-4 bg-border" />

        <View className="gap-2">
          <Label>
            <SectionLabel>Display name</SectionLabel>
          </Label>
          <Input
            value={slot.name}
            onChangeText={(name) => onChange({ name })}
            placeholder="Family"
            className="h-10 rounded-md border-border bg-background font-mono text-sm text-foreground"
          />
        </View>

        <View className="mt-4 gap-2">
          <Label>
            <SectionLabel>Calendars</SectionLabel>
          </Label>
          {calendars.length === 0 ? (
            <Text className="font-mono text-xs leading-5 text-muted-foreground">
              No calendars yet — sign an account in under Settings › Accounts.
            </Text>
          ) : (
            <View className="gap-3">
              {calendars.map((c) => (
                <View key={c.id} className="flex-row items-center gap-3 py-1">
                  <Checkbox
                    checked={slot.calendarIds.includes(c.id)}
                    onCheckedChange={() => toggleCalendar(c.id)}
                    className="rounded-sm border-border"
                  />
                  <View className="flex-1">
                    <Text className="font-mono text-sm text-foreground">{c.title}</Text>
                    {c.source ? (
                      <Text className="font-mono text-xs text-muted-foreground">{c.source}</Text>
                    ) : null}
                  </View>
                </View>
              ))}
            </View>
          )}
        </View>
      </Card>
    </Section>
  );
}
