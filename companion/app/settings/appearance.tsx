import { Screen, Section } from '~/components/screen';
import { Text } from '~/components/ui/text';
import { ToggleGroup, ToggleGroupItem } from '~/components/ui/toggle-group';
import { ACCENTS, useAccent } from '~/lib/accent';
import { colorScheme, useColorScheme } from 'nativewind';
import * as React from 'react';
import { Pressable, View } from 'react-native';

export default function AppearanceScreen() {
  const { colorScheme: scheme } = useColorScheme();
  const { accent, setAccent } = useAccent();
  const isDark = scheme === 'dark';

  return (
    <Screen title="Appearance" back>
      <Section>
        <ToggleGroup
          type="single"
          value={isDark ? 'dark' : 'light'}
          onValueChange={(v?: string) => v && colorScheme.set(v as 'light' | 'dark')}
          className="flex-row gap-2">
          {/* No `bg-background` here, and that is the whole reason the selection
              is visible: ToggleGroupItem applies `bg-accent` when it is selected,
              cn() merges this className AFTER it, and two conflicting backgrounds
              resolve last-wins - so setting the ground explicitly made both
              buttons look identical in every state. */}
          <ToggleGroupItem
            value="light"
            className="flex-1 rounded-md border border-border">
            <Text className="font-mono-md text-xs uppercase tracking-label">Light</Text>
          </ToggleGroupItem>
          <ToggleGroupItem
            value="dark"
            className="flex-1 rounded-md border border-border">
            <Text className="font-mono-md text-xs uppercase tracking-label">Dark</Text>
          </ToggleGroupItem>
        </ToggleGroup>
      </Section>

      <Section label="Pop">
        <View className="flex-row gap-3">
          {ACCENTS.map((a) => {
            const selected = a.id === accent.id;
            return (
              <Pressable
                key={a.id}
                onPress={() => setAccent(a)}
                className="flex-1 items-center gap-2">
                <View
                  className={`h-11 w-full rounded-md ${selected ? 'border-2 border-foreground' : 'border border-border'}`}
                  style={{ backgroundColor: a.swatch }}
                />
                <Text
                  className={`font-mono text-xs ${selected ? 'text-foreground' : 'text-muted-foreground'}`}>
                  {a.name}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </Section>
    </Screen>
  );
}
