import { Screen } from '~/components/screen';
import { Button } from '~/components/ui/button';
import { Icon } from '~/components/ui/icon';
import { Input } from '~/components/ui/input';
import { Text } from '~/components/ui/text';
import { isGoogleClientId } from '~/src/calendar/google-config';
import { isMicrosoftClientId } from '~/src/calendar/microsoft-config';
import type { Provider } from '~/src/calendar/providers';
import { useDevice } from '~/src/state/device';
import { CalendarDays, ExternalLink, Grid2x2 } from 'lucide-react-native';
import * as React from 'react';
import { Linking, Pressable, View } from 'react-native';

const GOOGLE_GUIDE = 'https://github.com/tim-boop/bozo/blob/main/companion/docs/GOOGLE_ACCOUNTS.md';
const MICROSOFT_GUIDE =
  'https://github.com/tim-boop/bozo/blob/main/companion/docs/MICROSOFT_ACCOUNTS.md';

/* One provider's sign-in setup page. Accounts themselves stay listed on Calendars. */
export function ProviderSetupScreen({ provider }: { provider: Provider }) {
  const {
    accounts,
    accountBusy,
    signingProvider,
    signIn,
    googleClientId,
    setGoogleClientId,
    microsoftClientId,
    setMicrosoftClientId,
  } = useDevice();

  const cfg =
    provider === 'microsoft'
      ? {
          title: 'Microsoft',
          setupTitle: 'Microsoft sign-in',
          fieldLabel: 'Account ID',
          placeholder: '00000000-0000-0000-0000-000000000000',
          note: 'Sign-in uses your own Microsoft Entra app registration, not the app author’s.',
          docsLabel: 'Read the Microsoft setup guide',
          docsUrl: MICROSOFT_GUIDE,
          invalidMessage: 'That doesn’t look like an Account ID.',
          validate: isMicrosoftClientId,
          signInLabel: 'Sign in with Microsoft',
        }
      : {
          title: 'Google',
          setupTitle: 'Google sign-in',
          fieldLabel: 'Client ID',
          placeholder: '000000-xxxxxxxx.apps.googleusercontent.com',
          note: 'Sign-in uses your own Google Cloud OAuth client, not the app author’s.',
          docsLabel: 'Read the Google setup guide',
          docsUrl: GOOGLE_GUIDE,
          invalidMessage: 'That doesn’t end in .apps.googleusercontent.com.',
          validate: isGoogleClientId,
          signInLabel: 'Sign in with Google',
        };

  const ProviderIcon = provider === 'microsoft' ? Grid2x2 : CalendarDays;
  const clientId = provider === 'microsoft' ? microsoftClientId : googleClientId;
  const saveClientId = provider === 'microsoft' ? setMicrosoftClientId : setGoogleClientId;
  const [draft, setDraft] = React.useState(clientId);
  const [error, setError] = React.useState<string | null>(null);
  React.useEffect(() => setDraft(clientId), [clientId]);

  const trimmed = draft.trim();
  const valid = cfg.validate(trimmed);
  const configured = cfg.validate(clientId);
  const dirty = trimmed !== clientId;
  const signing = signingProvider === provider;

  const providerAccounts = accounts.filter((a) => a.provider === provider);
  const revoked = providerAccounts.filter((a) => a.authError).length;
  const signedIn = providerAccounts.length - revoked;
  let statusTitle = 'Not connected';
  let statusSub = 'No account signed in';
  if (signedIn > 0) {
    statusTitle = 'Connected';
    statusSub = `${signedIn} ${signedIn === 1 ? 'account' : 'accounts'} signed in${
      revoked > 0 ? `; ${revoked} ${revoked === 1 ? 'needs' : 'need'} sign-in` : ''
    }`;
  } else if (revoked > 0) {
    statusTitle = 'Sign-in needed';
    statusSub = `${revoked} ${revoked === 1 ? 'account needs' : 'accounts need'} sign-in`;
  }

  const startSignIn = async () => {
    setError(null);
    const result = await signIn(provider);
    if (!result.ok && !result.cancelled) setError(result.message);
  };

  return (
    <Screen
      title={cfg.title}
      sub="Read-only calendar sign-in."
      back
      backLabel="Calendars"
      backTo="/settings/accounts">
      <View className="gap-4 px-[18px]">
        <View className="flex-row items-center gap-3 rounded-lg border border-border bg-card px-3 py-3">
          <View className="h-9 w-9 items-center justify-center rounded-md bg-pop">
            <Icon as={ProviderIcon} size={16} className="text-pop-foreground" />
          </View>
          <View className="min-w-0 flex-1">
            <Text className="font-sans-sb text-sm text-foreground">{statusTitle}</Text>
            <Text className="mt-0.5 font-sans text-xs text-muted-foreground">{statusSub}</Text>
          </View>
        </View>

        <View className="gap-2 rounded-lg border border-border bg-card p-3">
          <Text className="font-sans-sb text-sm text-foreground">{cfg.setupTitle}</Text>
          <Text className="font-sans text-xs leading-5 text-muted-foreground">{cfg.note}</Text>
          <Pressable
            onPress={() => void Linking.openURL(cfg.docsUrl)}
            accessibilityRole="link"
            className="flex-row items-center gap-1 self-start py-0.5">
            <Text className="font-sans text-xs text-pop underline">{cfg.docsLabel}</Text>
            <Icon as={ExternalLink} size={11} className="text-pop" />
          </Pressable>

          <View className="mt-1 gap-1.5">
            <Text className="font-sans text-xs text-muted-foreground">{cfg.fieldLabel}</Text>
            <Input
              value={draft}
              onChangeText={setDraft}
              placeholder={cfg.placeholder}
              autoCapitalize="none"
              autoCorrect={false}
              spellCheck={false}
              editable={!accountBusy}
              className="font-mono text-xs"
            />
            {trimmed && !valid ? (
              <Text className="font-sans text-xs leading-5 text-destructive">
                {cfg.invalidMessage}
              </Text>
            ) : null}
          </View>

          <View className="mt-1 flex-row items-center gap-3">
            <Button
              variant="outline"
              disabled={!valid || !dirty || accountBusy}
              onPress={() => void saveClientId(trimmed)}
              className="h-9 rounded-md border-border px-3">
              <Text className="font-sans-md text-xs text-foreground">
                {dirty || !configured ? 'Save' : 'Saved'}
              </Text>
            </Button>
            <Button
              disabled={accountBusy || !configured}
              onPress={() => void startSignIn()}
              className="ml-auto h-9 rounded-md bg-foreground px-3">
              <Text className="font-sans-md text-xs text-background">
                {signing ? `Signing in with ${cfg.title}…` : cfg.signInLabel}
              </Text>
            </Button>
          </View>

          {error ? (
            <Text className="font-sans text-xs leading-5 text-destructive">{error}</Text>
          ) : null}
        </View>

        <Text className="font-sans text-xs leading-5 text-dim">
          Calendars stay read-only. Events are shared with the board over Bluetooth, not uploaded
          anywhere else.
        </Text>
      </View>
    </Screen>
  );
}
