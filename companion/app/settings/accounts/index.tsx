import { Screen, SectionLabel } from '~/components/screen';
import { SettingsRow } from '~/components/settings-row';
import { Status } from '~/components/status';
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
import { Button } from '~/components/ui/button';
import { Icon } from '~/components/ui/icon';
import { Text } from '~/components/ui/text';
import { isGoogleClientId } from '~/src/calendar/google-config';
import { isMicrosoftClientId } from '~/src/calendar/microsoft-config';
import { providerLabel, type Provider } from '~/src/calendar/providers';
import type { Account } from '~/src/store/accounts';
import { useDevice } from '~/src/state/device';
import { useFocusEffect, useRouter } from 'expo-router';
import { AlertTriangle, CalendarDays, Grid2x2 } from 'lucide-react-native';
import * as React from 'react';
import { Pressable, View } from 'react-native';

/* How stale a calendar list may get before the screen re-reads it on arrival. */
const CALENDARS_STALE_MS = 6 * 60 * 60_000;

export default function CalendarsScreen() {
  const {
    accounts,
    accountBusy,
    signIn,
    signOut,
    refreshAccount,
    googleClientId,
    microsoftClientId,
  } = useDevice();
  const router = useRouter();
  const [errors, setErrors] = React.useState<Partial<Record<Provider, string | null>>>({});

  const startSignIn = async (provider: Provider) => {
    setErrors((e) => ({ ...e, [provider]: null }));
    const result = await signIn(provider);
    // A cancelled sign-in is a decision, not a failure.
    if (!result.ok && !result.cancelled) {
      setErrors((e) => ({ ...e, [provider]: result.message }));
    }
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
        const stale = Date.now() - account.calendarsAt >= CALENDARS_STALE_MS;
        if (!account.authError && !stale) continue;
        void refreshRef.current(account);
      }
    }, [])
  );

  const revoked = accounts.filter((a) => a.authError).length;
  const sub =
    accounts.length === 0
      ? 'No accounts yet.'
      : `${accounts.length === 1 ? 'Read only' : 'All read only'}${
          revoked > 0 ? `; ${revoked === 1 ? 'one needs' : `${revoked} need`} sign-in` : ''
        }.`;

  const providerStatus = (provider: Provider) => {
    const list = accounts.filter((a) => a.provider === provider);
    const needsSignIn = list.some((a) => a.authError);
    const configured =
      provider === 'microsoft'
        ? isMicrosoftClientId(microsoftClientId)
        : isGoogleClientId(googleClientId);
    return {
      value: needsSignIn
        ? 'Sign-in needed'
        : list.length > 0
          ? 'Connected'
          : configured
            ? 'Not connected'
            : 'Not set up',
      fault: needsSignIn,
    };
  };
  const googleStatus = providerStatus('google');
  const microsoftStatus = providerStatus('microsoft');

  return (
    <Screen title="Calendars" sub={sub} back>
      <View className="gap-3 px-[18px]">
        {accounts.length > 0 ? (
          <View className="gap-2">
            <SectionLabel>Signed in</SectionLabel>
            <View className="overflow-hidden rounded-lg border border-border bg-card">
              {accounts.map((account, i) => (
                <AccountRow
                  key={`${account.provider}:${account.id}`}
                  account={account}
                  first={i === 0}
                  busy={accountBusy}
                  signInError={errors[account.provider] ?? null}
                  onSignIn={() => void startSignIn(account.provider)}
                  onSignOut={() => void signOut(account)}
                />
              ))}
            </View>
          </View>
        ) : null}

        <View className="gap-2">
          <SectionLabel>Providers</SectionLabel>
          <View className="gap-3">
            <View className="overflow-hidden rounded-lg border border-border bg-card">
              <SettingsRow
                title="Google"
                description="Read-only Google calendars"
                value={googleStatus.value}
                fault={googleStatus.fault}
                icon={<Icon as={CalendarDays} size={14} className="text-muted-foreground" />}
                onPress={() => router.push('/settings/accounts/google')}
              />
            </View>
            <View className="overflow-hidden rounded-lg border border-border bg-card">
              <SettingsRow
                title="Microsoft"
                description="Outlook.com or Microsoft 365"
                value={microsoftStatus.value}
                fault={microsoftStatus.fault}
                icon={<Icon as={Grid2x2} size={14} className="text-muted-foreground" />}
                onPress={() => router.push('/settings/accounts/microsoft')}
              />
            </View>
          </View>
        </View>
      </View>
    </Screen>
  );
}

function AccountRow({
  account,
  first,
  busy,
  signInError,
  onSignIn,
  onSignOut,
}: {
  account: Account;
  first: boolean;
  busy: boolean;
  signInError: string | null;
  onSignIn: () => void;
  onSignOut: () => void;
}) {
  const label = providerLabel(account.provider);
  const revokeAt =
    account.provider === 'microsoft' ? 'account.microsoft.com' : 'myaccount.google.com';

  return (
    <View className={first ? undefined : 'border-t border-border'}>
      <View className="flex-row items-start justify-between gap-3 px-3 py-2.5">
        <View className="min-w-0 flex-1">
          <Text className="font-mono text-xs text-foreground">{account.email}</Text>
          <Text className="mt-1 font-sans text-xs text-dim">
            {label} · {account.calendars.length}{' '}
            {account.calendars.length === 1 ? 'calendar' : 'calendars'}, read only
          </Text>
        </View>
        <Status tone={account.authError ? 'warn' : 'ok'}>
          {account.authError ? 'Sign-in needed' : 'Signed in'}
        </Status>
      </View>

      {account.authError ? (
        <>
          <View className="flex-row gap-2 border-t border-border bg-secondary px-3 py-2.5">
            <Icon as={AlertTriangle} size={13} className="mt-0.5 text-destructive" />
            <Text className="min-w-0 flex-1 font-sans text-xs leading-[17px] text-muted-foreground">
              {label} stopped accepting this account (
              <Text className="font-mono text-xs text-foreground">{account.authError}</Text>
              ). Its days are frozen until you sign in again.
            </Text>
          </View>
          <View className="flex-row items-center gap-3 border-t border-border px-3 py-2">
            <Button
              disabled={busy}
              onPress={onSignIn}
              className="h-9 rounded-md bg-foreground px-3">
              <Text className="font-sans-md text-xs text-background">Sign in again</Text>
            </Button>
            <Pressable onPress={onSignOut} accessibilityRole="button">
              <Text className="font-sans text-xs text-muted-foreground underline">Remove</Text>
            </Pressable>
          </View>
          {signInError ? (
            <Text className="px-3 pb-2.5 font-sans text-xs leading-5 text-destructive">
              {signInError}
            </Text>
          ) : null}
        </>
      ) : (
        <View className="flex-row items-center gap-3 border-t border-border px-3 py-2">
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button
                variant="outline"
                disabled={busy}
                className="h-9 rounded-md border-border px-3">
                <Text className="font-sans-md text-xs text-foreground">Sign out</Text>
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent className="rounded-lg border-border bg-card">
              <AlertDialogHeader>
                <AlertDialogTitle className="font-sans-sb text-lg text-foreground">
                  Sign out of {account.email}?
                </AlertDialogTitle>
                <AlertDialogDescription className="font-sans text-sm leading-5 text-muted-foreground">
                  Removes its {label} calendars from every slot and deletes the saved sign-in from
                  this phone. The account itself is untouched. Revoke the app’s access at {revokeAt}{' '}
                  if you want that too.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel className="rounded-md border-border">
                  <Text className="font-sans-md text-sm">Cancel</Text>
                </AlertDialogCancel>
                <AlertDialogAction className="rounded-md bg-destructive" onPress={onSignOut}>
                  <Text className="font-sans-md text-sm text-destructive-foreground">Sign out</Text>
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </View>
      )}
    </View>
  );
}
