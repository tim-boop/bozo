import { Screen } from '~/components/screen';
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
import { Input } from '~/components/ui/input';
import { Text } from '~/components/ui/text';
import { isGoogleClientId } from '~/src/calendar/google-config';
import type { GoogleAccount } from '~/src/store/accounts';
import { useDevice } from '~/src/state/device';
import { useFocusEffect } from 'expo-router';
import { AlertTriangle } from 'lucide-react-native';
import * as React from 'react';
import { Pressable, View } from 'react-native';

/* How stale a calendar list may get before the screen re-reads it on arrival.
 * Google's list changes without telling anyone. */
const CALENDARS_STALE_MS = 6 * 60 * 60_000;

export default function AccountsScreen() {
  const {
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
      /* Retry failed and stale accounts on arrival: the failure may have been the
       * network, and this is where a person comes to check. */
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
      ? 'No Google accounts yet.'
      : `${accounts.length === 1 ? 'Read only' : 'Both read only'}${
          revoked > 0 ? `; ${revoked === 1 ? 'one needs' : `${revoked} need`} sign-in` : ''
        }.`;

  return (
    <Screen title="Accounts" sub={accounts.length > 0 ? sub : 'No Google accounts yet.'} back>
      <View className="gap-3 px-[18px]">
        {accounts.length > 0 ? (
          <View className="overflow-hidden rounded-lg border border-border bg-card">
            {accounts.map((account, i) => (
              <AccountRow
                key={account.id}
                account={account}
                first={i === 0}
                busy={accountBusy}
                onSignIn={() => void startSignIn()}
                onSignOut={() => void signOut(account)}
              />
            ))}
          </View>
        ) : null}

        <AddAccount
          busy={accountBusy}
          error={error}
          configured={isGoogleClientId(googleClientId)}
          clientId={googleClientId}
          onSaveClientId={setGoogleClientId}
          onSignIn={() => void startSignIn()}
        />
      </View>
    </Screen>
  );
}

function AccountRow({
  account,
  first,
  busy,
  onSignIn,
  onSignOut,
}: {
  account: GoogleAccount;
  first: boolean;
  busy: boolean;
  onSignIn: () => void;
  onSignOut: () => void;
}) {
  return (
    <View className={first ? undefined : 'border-t border-border'}>
      <View className="flex-row items-start justify-between gap-3 px-3 py-2.5">
        <View className="min-w-0 flex-1">
          <Text className="font-mono text-xs text-foreground">{account.email}</Text>
          <Text className="mt-1 font-sans text-xs text-dim">
            {account.calendars.length} {account.calendars.length === 1 ? 'calendar' : 'calendars'},
            read only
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
              Google stopped accepting this account (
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
                  Its calendars are removed from every slot and the saved sign-in is deleted from
                  this phone. The account itself is untouched. Revoke the app’s access at
                  myaccount.google.com if you want that too.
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

/* A browser tab, one read-only calendar scope, and the user's own Google Cloud
 * OAuth client. Nothing is stored or shipped behind the id; see
 * docs/GOOGLE_ACCOUNTS.md. */
function AddAccount({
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
  const [editing, setEditing] = React.useState(!configured);
  React.useEffect(() => setDraft(clientId), [clientId]);

  const trimmed = draft.trim();
  const valid = isGoogleClientId(trimmed);
  const dirty = trimmed !== clientId;

  return (
    <View className="gap-3 rounded-lg border border-border bg-card px-3 py-3">
      <View className="flex-row items-center justify-between gap-3">
        <Text className="min-w-0 flex-1 font-sans-md text-sm text-foreground">
          Add a Google account
        </Text>
        <Button
          disabled={busy || !configured}
          onPress={onSignIn}
          className="h-9 rounded-md bg-foreground px-3">
          <Text className="font-sans-md text-xs text-background">
            {busy ? 'Signing in…' : 'Sign in'}
          </Text>
        </Button>
      </View>

      {configured && !editing ? (
        <View className="flex-row items-center gap-2">
          <Text className="font-sans text-xs text-dim">Using your own client id.</Text>
          <Pressable onPress={() => setEditing(true)} accessibilityRole="button">
            <Text className="font-sans text-xs text-pop underline">Change</Text>
          </Pressable>
        </View>
      ) : (
        <View className="gap-2">
          <Text className="font-sans text-xs text-muted-foreground">Google client id</Text>
          <Input
            value={draft}
            onChangeText={setDraft}
            placeholder="000000-xxxxxxxx.apps.googleusercontent.com"
            autoCapitalize="none"
            autoCorrect={false}
            spellCheck={false}
            className="h-10 rounded-md border-border bg-background font-mono text-xs text-foreground"
          />
          <View className="flex-row items-center gap-3">
            <Button
              variant="outline"
              disabled={!valid || !dirty}
              onPress={() => void onSaveClientId(trimmed)}
              className="h-9 rounded-md border-border px-3">
              <Text className="font-sans-md text-xs text-foreground">
                {dirty || !configured ? 'Save' : 'Saved'}
              </Text>
            </Button>
            {configured ? (
              <Pressable onPress={() => setEditing(false)} accessibilityRole="button">
                <Text className="font-sans text-xs text-muted-foreground underline">Cancel</Text>
              </Pressable>
            ) : null}
            {trimmed && !valid ? (
              <Text className="flex-1 font-sans text-xs text-destructive">
                That doesn’t end in .apps.googleusercontent.com.
              </Text>
            ) : null}
          </View>
          <Text className="font-sans text-xs leading-5 text-dim">
            Sign-in uses your own Google Cloud OAuth client, not the app author’s. Create one for
            package io.github.timboop.bozo and paste its client id here.
          </Text>
        </View>
      )}

      {error ? <Text className="font-sans text-xs leading-5 text-destructive">{error}</Text> : null}
    </View>
  );
}
