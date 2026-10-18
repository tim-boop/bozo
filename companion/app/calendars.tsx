import { Screen, Section, SectionLabel } from '~/components/screen';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '~/components/ui/alert-dialog';
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';
import { Card } from '~/components/ui/card';
import { Checkbox } from '~/components/ui/checkbox';
import { Input } from '~/components/ui/input';
import { Label } from '~/components/ui/label';
import { Separator } from '~/components/ui/separator';
import { Switch } from '~/components/ui/switch';
import { Text } from '~/components/ui/text';
import { isGoogleClientId } from '~/src/calendar/google-config';
import type { SlotCalendar } from '~/src/calendar/catalog';
import type { GoogleAccount } from '~/src/store/accounts';
import type { SlotConfig } from '~/src/store/settings';
import { useDevice } from '~/src/state/device';
import { useFocusEffect } from 'expo-router';
import * as React from 'react';
import { View } from 'react-native';

/* How stale an account's calendar list may get before this screen quietly re-reads
 * it. There used to be a Refresh button; it was one more control for a job nobody
 * should have to know about, so the screen does it on arrival instead. Google's
 * list changes without telling anyone - a calendar shared with you just appears -
 * and the only moment that matters is when someone is looking at the picker
 * wondering where it is, which is exactly now. */
const CALENDARS_STALE_MS = 6 * 60 * 60_000;

export default function CalendarsScreen() {
  const {
    settings,
    updateSlot,
    calendars,
    accounts,
    accountBusy,
    signIn,
    signOut,
    refreshAccount,
    googleClientId,
    setGoogleClientId,
  } = useDevice();
  const [error, setError] = React.useState<string | null>(null);

  const startSignIn = async () => {
    setError(null);
    const result = await signIn();
    // A cancelled sign-in is a decision, not a failure. Saying so would be noise.
    if (!result.ok && !result.cancelled) setError(result.message);
  };

  /* Refs, not the values: this runs on focus, and re-running it whenever an account
   * object changes identity is how a refresh triggers the next refresh. */
  const accountsRef = React.useRef(accounts);
  accountsRef.current = accounts;
  const refreshRef = React.useRef(refreshAccount);
  refreshRef.current = refreshAccount;

  useFocusEffect(
    React.useCallback(() => {
      for (const account of accountsRef.current) {
        if (account.authError) continue; // it cannot be read; say so, don't retry
        if (Date.now() - account.calendarsAt < CALENDARS_STALE_MS) continue;
        void refreshRef.current(account);
      }
    }, []),
  );

  return (
    <Screen title="Set up calendars">
      <Section label="Accounts">
        {accounts.map((account) => (
          <AccountCard
            key={account.id}
            account={account}
            busy={accountBusy}
            onSignIn={() => void startSignIn()}
            onSignOut={() => void signOut(account)}
          />
        ))}
        <AddAccountCard
          busy={accountBusy}
          error={error}
          configured={isGoogleClientId(googleClientId)}
          clientId={googleClientId}
          onSaveClientId={setGoogleClientId}
          onSignIn={() => void startSignIn()}
        />
      </Section>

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

/* One signed-in Google account: the address, and the way out.
 *
 * The address is the whole identity. There was a user-settable name here too, on
 * the theory that the slot picker needed something friendlier to group by - but an
 * address is already unambiguous, which is the only property that job needs, and a
 * second name for the same account is a thing to keep in sync for no gain. */
function AccountCard({
  account,
  busy,
  onSignIn,
  onSignOut,
}: {
  account: GoogleAccount;
  busy: boolean;
  onSignIn: () => void;
  onSignOut: () => void;
}) {
  return (
    <Card className="gap-0 rounded-lg border border-border bg-card p-4">
      <View className="flex-row items-center justify-between gap-3">
        <Text className="flex-1 font-mono text-sm text-foreground">{account.email}</Text>
        {account.authError ? (
          /* The one pop on this screen, and it earns it the way ERR does on the
             panel: a revoked account otherwise just stops producing events, which is
             indistinguishable from a quiet week. */
          <Badge className="rounded-sm border-0 bg-pop px-2">
            <Text className="font-mono-bd text-xs uppercase tracking-label text-pop-foreground">
              Sign in again
            </Text>
          </Badge>
        ) : null}
      </View>

      {account.authError ? (
        <Text className="mt-3 font-mono text-xs leading-5 text-muted-foreground">
          Google stopped accepting this account ({account.authError}). Its days are
          frozen at whatever was last fetched until you sign in again.
        </Text>
      ) : null}

      <View className="mt-4 flex-row gap-2">
        {account.authError ? (
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onPress={onSignIn}
            className="rounded-md border-border">
            <Text className="font-mono-md text-xs uppercase tracking-label text-foreground">
              Sign in
            </Text>
          </Button>
        ) : null}

        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button
              variant="outline"
              disabled={busy}
              className="h-9 rounded-md border-border px-4">
              <Text className="font-mono-md text-xs uppercase tracking-label text-foreground">
                Sign out
              </Text>
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent className="rounded-lg border-border bg-card">
            <AlertDialogHeader>
              <AlertDialogTitle className="font-mono-bd text-lg text-foreground">
                Sign out of {account.email}?
              </AlertDialogTitle>
              <AlertDialogDescription className="font-mono text-sm text-muted-foreground">
                Its calendars are removed from every slot and the saved sign-in is
                deleted from this phone. The account itself is untouched — revoke the
                app’s access at myaccount.google.com if you want that too.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel className="rounded-md border-border">
                <Text className="font-mono-md text-sm">Cancel</Text>
              </AlertDialogCancel>
              <AlertDialogAction className="rounded-md bg-pop" onPress={onSignOut}>
                <Text className="font-mono-md text-sm text-pop-foreground">Sign out</Text>
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </View>
    </Card>
  );
}

/* Getting another account in: a browser tab, one read-only calendar scope, and the
 * account goes nowhere else on the phone.
 *
 * Sign-in uses the user's OWN Google Cloud OAuth client, never one baked into the
 * app - that is what lets this project be published without its author's id
 * becoming everyone's. The field below is where that id goes; nothing is stored or
 * shipped behind it. See docs/GOOGLE_ACCOUNTS.md. */
function AddAccountCard({
  busy,
  error,
  configured,
  clientId,
  onSaveClientId,
  onSignIn,
}: {
  busy: boolean;
  error: string | null;
  configured: boolean;
  clientId: string;
  onSaveClientId: (id: string) => Promise<void>;
  onSignIn: () => void;
}) {
  const [draft, setDraft] = React.useState(clientId);
  React.useEffect(() => setDraft(clientId), [clientId]);

  const trimmed = draft.trim();
  const valid = isGoogleClientId(trimmed);
  const dirty = trimmed !== clientId;

  return (
    <Card className="gap-0 rounded-lg border border-border bg-card p-4">
      <View className="flex-row items-center justify-between gap-3">
        <Text className="flex-1 font-mono-md text-sm text-foreground">Add a Google account</Text>
        <Button
          variant="outline"
          disabled={busy || !configured}
          onPress={onSignIn}
          className="h-9 rounded-md border-border px-4">
          <Text className="font-mono-md text-xs uppercase tracking-label text-foreground">
            {busy ? 'Signing in…' : 'Sign in'}
          </Text>
        </Button>
      </View>

      <View className="mt-4 gap-2">
        <Label>
          <SectionLabel>Google client id</SectionLabel>
        </Label>
        <Input
          value={draft}
          onChangeText={setDraft}
          placeholder="000000-xxxxxxxx.apps.googleusercontent.com"
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          className="h-10 rounded-md border-border bg-background font-mono text-sm text-foreground"
        />
        <View className="flex-row items-center gap-3">
          <Button
            variant="outline"
            size="sm"
            disabled={!valid || !dirty}
            onPress={() => void onSaveClientId(trimmed)}
            className="rounded-md border-border">
            <Text className="font-mono-md text-xs uppercase tracking-label text-foreground">
              {dirty || !configured ? 'Save' : 'Saved'}
            </Text>
          </Button>
          {trimmed && !valid ? (
            <Text className="flex-1 font-mono text-xs text-muted-foreground">
              That doesn’t end in .apps.googleusercontent.com.
            </Text>
          ) : null}
        </View>
        <Text className="font-mono text-xs leading-5 text-muted-foreground">
          {configured
            ? 'From your own Google Cloud project. Changing it later means signing every account in again.'
            : 'Sign-in uses your own Google Cloud OAuth client, not the app author’s. Create one for package io.github.timboop.bozo — see docs/GOOGLE_ACCOUNTS.md — and paste its client id here.'}
        </Text>
      </View>

      {error ? (
        <Text className="mt-3 font-mono text-xs leading-5 text-muted-foreground">{error}</Text>
      ) : null}
    </Card>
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
            <Text className="font-mono text-xs text-muted-foreground">
              No calendars to show yet — sign in above.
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
