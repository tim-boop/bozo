import { Screen } from '~/components/screen';
import { SettingsRow } from '~/components/settings-row';
import { Icon } from '~/components/ui/icon';
import { Text } from '~/components/ui/text';
import {
  loadTodoistConfig,
  loadTodoistToken,
  type TodoistConfig,
} from '~/src/integrations/todoist/store';
import { useFocusEffect, useRouter } from 'expo-router';
import { ListTodo } from 'lucide-react-native';
import * as React from 'react';
import { View } from 'react-native';

/* The integration list. One row today; the shape is here so a second one is a
 * row, not a rewrite. */
export default function IntegrationsScreen() {
  const router = useRouter();
  const [config, setConfig] = React.useState<TodoistConfig | null>(null);
  const [hasToken, setHasToken] = React.useState(false);

  useFocusEffect(
    React.useCallback(() => {
      let alive = true;
      void (async () => {
        const [next, token] = await Promise.all([loadTodoistConfig(), loadTodoistToken()]);
        if (!alive) return;
        setConfig(next);
        setHasToken(!!token);
      })();
      return () => {
        alive = false;
      };
    }, [])
  );

  const connected = !!config && hasToken;
  const enabled = connected && config.enabled;
  const value = connected
    ? enabled
      ? config.projectId
        ? (config.projectName ?? 'On')
        : 'Choose project'
      : 'Off'
    : 'Not connected';
  const fault = !!config?.enabled && (!hasToken || !config.projectId);
  const sub = connected
    ? enabled
      ? config.projectId
        ? `Notes go to ${config.projectName ?? 'Todoist'}.`
        : 'Choose a project to send notes.'
      : 'Sending is off.'
    : 'No integrations connected.';

  return (
    <Screen title="Integrations" sub={sub} back>
      <View className="gap-3 px-[18px]">
        <View className="overflow-hidden rounded-lg border border-border bg-card">
          <SettingsRow
            title="Todoist"
            description="Voice notes become tasks"
            value={value}
            fault={fault}
            icon={<Icon as={ListTodo} size={14} className="text-muted-foreground" />}
            onPress={() => router.push('/settings/integrations/todoist')}
          />
        </View>

        <Text className="mt-1 font-sans text-xs leading-5 text-dim">
          {config?.attachAudio
            ? 'Audio is uploaded with each task. The transcript is the task.'
            : 'Audio stays on this phone. Only the transcript is sent.'}
        </Text>
      </View>
    </Screen>
  );
}
