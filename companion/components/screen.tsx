import { Icon } from '~/components/ui/icon';
import { Text } from '~/components/ui/text';
import { useAccent } from '~/lib/accent';
import { cn } from '~/lib/utils';
import { useRouter } from 'expo-router';
import { ChevronLeft } from 'lucide-react-native';
import * as React from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/* Page chrome, composed from registry primitives rather than replacing them.
 * Every screen is: an eyebrow, a title, and a stack of sections. Keeping that in
 * one place is what stops four screens from drifting into four layouts. */
export function Screen({
  eyebrow,
  title,
  titleElement,
  children,
  refreshing,
  onRefresh,
  back,
}: {
  /* Optional: a screen whose title says everything (the app's own name, "Set up
   * calendars") has nothing left for an eyebrow to add, and a line of metadata
   * above a title purely because the component has a slot for one is exactly the
   * filler this app is trying not to have. */
  eyebrow?: string;
  title: string;
  /* Replaces the rendered title with artwork - the Today screen's wordmark -
   * while `title` still stands in as the accessible name. Every other screen
   * leaves this unset and gets the plain text-display title. */
  titleElement?: React.ReactNode;
  children: React.ReactNode;
  /* Pull-to-refresh, when the screen has something to refresh. Deliberately part of
   * Screen rather than bolted onto each page: the gesture means the same thing
   * everywhere (go and ask the device), so it should look and sit the same too. */
  refreshing?: boolean;
  onRefresh?: () => void | Promise<unknown>;
  /* The one pushed-screen affordance: the stack header stays hidden so a title is
   * never said twice, and Android's hardware back is the only other way out. */
  back?: boolean;
}) {
  const insets = useSafeAreaInsets();
  const { accent } = useAccent();
  const router = useRouter();
  return (
    <ScrollView
      className="flex-1 bg-background"
      contentContainerStyle={{ paddingTop: insets.top + 28, paddingBottom: 48 }}
      refreshControl={
        onRefresh ? (
          <RefreshControl
            refreshing={refreshing ?? false}
            onRefresh={() => void onRefresh()}
            // RefreshControl takes colour props, not classNames - same exception
            // lib/nav-colors.ts exists for. The spinner is the one place the pop
            // colour appears without meaning "current event".
            colors={[accent.swatch]}
            tintColor={accent.swatch}
          />
        ) : undefined
      }
      showsVerticalScrollIndicator={false}>
      <View className="px-6">
        {back ? (
          <Pressable
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/settings'))}
            accessibilityRole="button"
            accessibilityLabel="Back to settings"
            className="-ml-1 mb-3 flex-row items-center gap-1 self-start py-1 pr-3">
            <Icon as={ChevronLeft} size={15} className="text-muted-foreground" />
            <Text className="font-mono-md text-xs uppercase tracking-label text-muted-foreground">
              Settings
            </Text>
          </Pressable>
        ) : null}
        {eyebrow ? <SectionLabel>{eyebrow}</SectionLabel> : null}
        {titleElement ? (
          <View
            accessibilityRole="header"
            accessibilityLabel={title}
            className={eyebrow ? 'mt-2' : undefined}>
            {titleElement}
          </View>
        ) : (
          <Text className={`font-mono-bd text-display text-foreground${eyebrow ? ' mt-2' : ''}`}>
            {title}
          </Text>
        )}
      </View>
      <View className="mt-8 gap-8">{children}</View>
    </ScrollView>
  );
}

/* Uppercase mono at 11px with the tracking opened up. The only label style in the
 * app - if a heading needs to be louder than this, it is a title, not a label. */
export function SectionLabel({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <Text
      className={cn(
        'font-mono-md text-xs uppercase tracking-label text-muted-foreground',
        className
      )}>
      {children}
    </Text>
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
    <View className={cn('gap-3 px-6', className)}>
      {label ? <SectionLabel>{label}</SectionLabel> : null}
      {children}
    </View>
  );
}
