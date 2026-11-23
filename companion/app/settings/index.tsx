import { Screen, Section } from '~/components/screen';
import { SettingsRow } from '~/components/settings-row';
import { Card } from '~/components/ui/card';
import { useAccent } from '~/lib/accent';
import { boardBadge } from '~/lib/board';
import { isModelDownloaded, modelById } from '~/src/notes/asr/models';
import { useDevice } from '~/src/state/device';
import { useRouter } from 'expo-router';
import { useColorScheme } from 'nativewind';

/* The hub. Four areas, one row each, each row saying what it is currently set to -
 * a settings screen that makes you open every section to find out what is wrong is
 * just a menu. Nothing here is configured; it all happens one tap in. */
export default function SettingsScreen() {
  const {
    settings,
    accounts,
    board,
    syncing,
    lastResult,
    lastSyncAt,
    linkStatus,
  } = useDevice();
  const { accent } = useAccent();
  const { colorScheme: scheme } = useColorScheme();
  const router = useRouter();

  const revoked = accounts.filter((a) => a.authError).length;
  const accountsValue =
    revoked > 0
      ? 'Sign in again'
      : accounts.length === 0
        ? 'None yet'
        : `${accounts.length} signed in`;

  const paired = settings.deviceId !== null;
  const badge = boardBadge({
    syncing,
    board,
    failed: lastResult?.outcome === 'failed',
    everSeen: board !== null || lastSyncAt !== null,
  });
  /* Battery optimisation is the one thing that can silently stop the standing
   * link, so it is the one Display fault worth surfacing up here. */
  const displayValue = linkStatus.batteryOptimised
    ? 'Needs attention'
    : !paired
      ? 'No display paired'
      : `${settings.deviceName ?? 'bozo'} · ${badge.label}`;

  const activeModel = modelById(settings.asrModelId);
  const modelReady =
    activeModel !== null &&
    activeModel.kind !== 'stub' &&
    isModelDownloaded(activeModel.id);

  return (
    <Screen title="Settings">
      <Section>
        <Card className="gap-0 rounded-lg border border-border bg-card p-0">
          <SettingsRow
            title="Accounts"
            value={accountsValue}
            fault={revoked > 0}
            onPress={() => router.push('/settings/accounts')}
          />
          <SettingsRow
            divider
            title="Display"
            value={displayValue}
            fault={linkStatus.batteryOptimised}
            onPress={() => router.push('/settings/display')}
          />
          <SettingsRow
            divider
            title="Transcription"
            value={modelReady && activeModel ? activeModel.label : 'No model'}
            fault={!modelReady}
            onPress={() => router.push('/settings/transcription')}
          />
          <SettingsRow
            divider
            title="Appearance"
            value={`${accent.name} · ${scheme === 'dark' ? 'Dark' : 'Light'}`}
            onPress={() => router.push('/settings/appearance')}
          />
        </Card>
      </Section>
    </Screen>
  );
}
