import { Screen } from '~/components/screen';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '~/components/ui/alert-dialog';
import { Button } from '~/components/ui/button';
import { Icon } from '~/components/ui/icon';
import { Input } from '~/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  type Option,
} from '~/components/ui/select';
import { Switch } from '~/components/ui/switch';
import { Text } from '~/components/ui/text';
import { noteDayLabel } from '~/lib/format';
import {
  createTodoistClient,
  TodoistError,
  type TodoistProject,
  type TodoistSection,
} from '~/src/integrations/todoist/api';
import { retryFailedTodoist } from '~/src/integrations/todoist/deliver';
import { parseLabels } from '~/src/integrations/todoist/task';
import {
  disconnectTodoist,
  loadTodoistConfig,
  loadTodoistToken,
  saveTodoistConfig,
  saveTodoistToken,
  type TodoistConfig,
} from '~/src/integrations/todoist/store';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { useFocusEffect } from 'expo-router';
import { ExternalLink, ListTodo, Unplug } from 'lucide-react-native';
import * as React from 'react';
import { Linking, Modal, Platform, Pressable, View } from 'react-native';

const DEVELOPER_URL = 'https://app.todoist.com/app/settings/integrations/developer';

type Busy = 'connect' | 'projects' | 'sections' | null;

/* One connection, one destination, one cutoff. Nothing here is per-note: a note
 * that needs a different destination is sent by hand from the player. */
export default function TodoistScreen() {
  const [config, setConfig] = React.useState<TodoistConfig | null>(null);
  const [hasToken, setHasToken] = React.useState(false);
  const [tokenRefused, setTokenRefused] = React.useState(false);
  const [token, setToken] = React.useState('');
  const [projects, setProjects] = React.useState<TodoistProject[]>([]);
  const [sections, setSections] = React.useState<TodoistSection[]>([]);
  const [busy, setBusy] = React.useState<Busy>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [confirming, setConfirming] = React.useState(false);
  const [labelsDraft, setLabelsDraft] = React.useState('');
  const [pickingDate, setPickingDate] = React.useState(false);

  React.useEffect(() => {
    setLabelsDraft(config?.labels.join(', ') ?? '');
  }, [config?.labels]);

  const handleError = React.useCallback((err: unknown) => {
    if (err instanceof TodoistError && (err.status === 401 || err.status === 403)) {
      setTokenRefused(true);
      setError('That token was refused. Paste a new one.');
      return;
    }
    setError(err instanceof TodoistError ? err.message : 'Todoist did not answer.');
  }, []);

  const readSections = React.useCallback(
    async (tokenValue: string, projectId: string) => {
      setBusy('sections');
      try {
        setSections(await createTodoistClient(tokenValue).listSections(projectId));
      } catch (err) {
        handleError(err);
      } finally {
        setBusy(null);
      }
    },
    [handleError]
  );

  const readProjects = React.useCallback(
    async (tokenValue: string, current: TodoistConfig) => {
      setBusy('projects');
      try {
        const list = await createTodoistClient(tokenValue).listProjects();
        setProjects(list);

        if (current.projectId) {
          const project = list.find((p) => p.id === current.projectId);
          if (
            project &&
            (project.name !== current.projectName || project.inbox !== current.projectInbox)
          ) {
            const next = {
              ...current,
              projectName: project.name,
              projectInbox: project.inbox,
            };
            await saveTodoistConfig(next);
            setConfig(next);
          }
          if (!project?.inbox) await readSections(tokenValue, current.projectId);
        } else {
          const inbox = list.find((p) => p.inbox) ?? list[0] ?? null;
          if (inbox) {
            const next = {
              ...current,
              projectId: inbox.id,
              projectName: inbox.name,
              projectInbox: inbox.inbox,
            };
            await saveTodoistConfig(next);
            setConfig(next);
          }
        }
      } catch (err) {
        handleError(err);
      } finally {
        setBusy(null);
      }
    },
    [handleError, readSections]
  );

  useFocusEffect(
    React.useCallback(() => {
      let alive = true;
      setTokenRefused(false);
      void (async () => {
        const [next, tokenValue] = await Promise.all([loadTodoistConfig(), loadTodoistToken()]);
        if (!alive) return;
        setConfig(next);
        setHasToken(!!tokenValue);
        if (tokenValue && next) await readProjects(tokenValue, next);
      })();
      return () => {
        alive = false;
      };
    }, [readProjects])
  );

  const connected = !!config && hasToken && !tokenRefused;

  const connect = async () => {
    const value = token.trim();
    if (!value) return;

    setBusy('connect');
    setError(null);
    try {
      const list = await createTodoistClient(value).listProjects();
      const inbox = list.find((p) => p.inbox) ?? list[0] ?? null;
      const next: TodoistConfig = {
        enabled: true,
        projectId: inbox?.id ?? null,
        projectName: inbox?.name ?? null,
        sectionId: null,
        sectionName: null,
        sinceEpoch: Math.floor(Date.now() / 1000),
        attachAudio: false,
        labels: [],
        priority: null,
        smartAdd: true,
        projectInbox: inbox?.inbox ?? false,
      };
      await saveTodoistToken(value);
      await saveTodoistConfig(next);
      setHasToken(true);
      setTokenRefused(false);
      setConfig(next);
      setProjects(list);
      setToken('');
      if (next.projectId && !inbox?.inbox) {
        await readSections(value, next.projectId);
      }
      void retryFailedTodoist().catch(() => undefined);
    } catch (err) {
      handleError(err);
    } finally {
      setBusy(null);
    }
  };

  const chooseProject = async (option: Option | undefined) => {
    if (!config || !option) return;
    const project = projects.find((p) => p.id === option.value);
    const next: TodoistConfig = {
      ...config,
      projectId: option.value,
      projectName: project?.name ?? option.label,
      projectInbox: project?.inbox ?? false,
      sectionId: null,
      sectionName: null,
    };
    await saveTodoistConfig(next);
    setConfig(next);
    setSections([]);
    void retryFailedTodoist().catch(() => undefined);

    const tokenValue = await loadTodoistToken();
    if (tokenValue && !project?.inbox) await readSections(tokenValue, option.value);
  };

  const chooseSection = async (option: Option | undefined) => {
    if (!config) return;
    const value = option && option.value !== 'none' ? option.value : null;
    const section = value ? sections.find((s) => s.id === value) : null;
    const next: TodoistConfig = {
      ...config,
      sectionId: value,
      sectionName: section?.name ?? (value ? (option?.label ?? null) : null),
    };
    await saveTodoistConfig(next);
    setConfig(next);
  };

  const setEnabled = async (enabled: boolean) => {
    if (!config) return;
    const next = { ...config, enabled };
    await saveTodoistConfig(next);
    setConfig(next);
    if (enabled) void retryFailedTodoist().catch(() => undefined);
  };

  const setAttachAudio = async (attachAudio: boolean) => {
    if (!config) return;
    const next = { ...config, attachAudio };
    await saveTodoistConfig(next);
    setConfig(next);
    if (attachAudio) void retryFailedTodoist().catch(() => undefined);
  };

  const saveLabels = async () => {
    if (!config) return;
    const labels = parseLabels(labelsDraft);
    const next = { ...config, labels };
    await saveTodoistConfig(next);
    setConfig(next);
    setLabelsDraft(labels.join(', '));
  };

  const setPriority = async (option: Option | undefined) => {
    if (!config || !option) return;
    const priority = option.value === 'none' ? null : Number(option.value);
    const next = { ...config, priority };
    await saveTodoistConfig(next);
    setConfig(next);
  };

  const setSmartAdd = async (smartAdd: boolean) => {
    if (!config) return;
    const next = { ...config, smartAdd };
    await saveTodoistConfig(next);
    setConfig(next);
  };

  const chooseDate = async (date: Date) => {
    if (!config) return;
    const sinceEpoch = Math.floor(
      new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime() / 1000
    );
    const next = { ...config, sinceEpoch };
    await saveTodoistConfig(next);
    setConfig(next);
  };

  const openDatePicker = () => {
    if (!config) return;
    const value = config.sinceEpoch > 0 ? new Date(config.sinceEpoch * 1000) : new Date();

    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({
        value,
        mode: 'date',
        maximumDate: new Date(),
        onChange: (event, date) => {
          if (event.type === 'set' && date) void chooseDate(date);
        },
      });
    } else {
      setPickingDate(true);
    }
  };

  const setCutoff = async (option: Option | undefined) => {
    if (!config || !option) return;
    if (option.value === 'pick') {
      openDatePicker();
      return;
    }
    const sinceEpoch =
      option.value === 'all'
        ? 0
        : option.value === 'today'
          ? startOfToday()
          : Math.floor(Date.now() / 1000);
    const next = { ...config, sinceEpoch };
    await saveTodoistConfig(next);
    setConfig(next);
  };

  const disconnect = async () => {
    setConfirming(false);
    await disconnectTodoist();
    setConfig(null);
    setHasToken(false);
    setTokenRefused(false);
    setProjects([]);
    setSections([]);
    setToken('');
    setError(null);
  };

  const project = projects.find((p) => p.id === config?.projectId);
  const inbox = project?.inbox ?? false;
  const cutoffValue =
    config?.sinceEpoch === 0
      ? 'all'
      : config?.sinceEpoch === startOfToday()
        ? 'today'
        : config && isStartOfDay(config.sinceEpoch)
          ? 'custom'
          : 'now';
  const cutoffLabel =
    cutoffValue === 'all'
      ? 'All notes'
      : cutoffValue === 'today'
        ? 'From today'
        : cutoffValue === 'custom' && config
          ? noteDayLabel(config.sinceEpoch)
          : 'From when connected';
  const cutoffCaption =
    config && config.sinceEpoch > 0
      ? `Notes before ${noteDayLabel(config.sinceEpoch)} stay on the phone.`
      : 'Every note on this phone is eligible.';
  const priorityValue = config?.priority == null ? 'none' : String(config.priority);

  return (
    <Screen
      title="Todoist"
      sub={
        connected
          ? config?.enabled
            ? 'New notes can become tasks.'
            : 'Sending is off.'
          : 'Paste a token to connect.'
      }
      back
      backLabel="Integrations"
      backTo="/settings/integrations">
      <View className="gap-4 px-[18px]">
        {config && hasToken && !tokenRefused ? (
          <>
            <View className="flex-row items-center gap-3 rounded-lg border border-border bg-card px-3 py-3">
              <View className="h-9 w-9 items-center justify-center rounded-md bg-pop">
                <Icon as={ListTodo} size={16} className="text-pop-foreground" />
              </View>
              <View className="min-w-0 flex-1">
                <Text className="font-sans-sb text-sm text-foreground">Connected</Text>
                <Text className="mt-0.5 font-sans text-xs text-muted-foreground">
                  {busy === 'projects'
                    ? 'Reading projects…'
                    : 'Token kept in this phone’s Keystore'}
                </Text>
              </View>
            </View>

            <View className="overflow-hidden rounded-lg border border-border bg-card">
              <View className="gap-1.5 px-3 py-3">
                <Text className="font-sans-sb text-xs text-muted-foreground">Destination</Text>
                <Text className="font-sans text-xs leading-5 text-dim">
                  Project, then an optional section.
                </Text>

                <Select
                  value={
                    config.projectId
                      ? {
                          value: config.projectId,
                          label: config.projectName ?? 'Project',
                        }
                      : undefined
                  }
                  onValueChange={(option) => void chooseProject(option)}>
                  <SelectTrigger className="mt-1.5">
                    <SelectValue placeholder="Choose a project" />
                  </SelectTrigger>
                  <SelectContent>
                    {projects.map((p) => (
                      <SelectItem key={p.id} value={p.id} label={p.name}>
                        {p.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                {!inbox ? (
                  <Select
                    value={{
                      value: config.sectionId ?? 'none',
                      label: config.sectionName ?? 'No section',
                    }}
                    onValueChange={(option) => void chooseSection(option)}>
                    <SelectTrigger disabled={busy === 'sections'}>
                      <SelectValue placeholder="No section" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none" label="No section">
                        No section
                      </SelectItem>
                      {sections.map((s) => (
                        <SelectItem key={s.id} value={s.id} label={s.name}>
                          {s.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <Text className="font-sans text-xs text-dim">Inbox has no sections.</Text>
                )}
              </View>
            </View>

            <View className="overflow-hidden rounded-lg border border-border bg-card">
              <View className="gap-1.5 px-3 py-3">
                <Text className="font-sans-sb text-xs text-muted-foreground">Task defaults</Text>

                <Text className="mt-1 font-sans-sb text-sm text-foreground">Labels</Text>
                <Input
                  value={labelsDraft}
                  onChangeText={setLabelsDraft}
                  onEndEditing={() => void saveLabels()}
                  onSubmitEditing={() => void saveLabels()}
                  placeholder="Comma separated"
                  autoCapitalize="none"
                  autoCorrect={false}
                  returnKeyType="done"
                />
                <Text className="font-sans text-xs text-dim">
                  Comma separated; leave empty for none.
                </Text>

                <Text className="mt-2 font-sans-sb text-sm text-foreground">Priority</Text>
                <Select
                  value={{ value: priorityValue, label: priorityLabel(config.priority) }}
                  onValueChange={(option) => void setPriority(option)}>
                  <SelectTrigger>
                    <SelectValue placeholder="None" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none" label="None">
                      None
                    </SelectItem>
                    <SelectItem value="4" label="P1 · urgent">
                      P1 · urgent
                    </SelectItem>
                    <SelectItem value="3" label="P2 · high">
                      P2 · high
                    </SelectItem>
                    <SelectItem value="2" label="P3 · medium">
                      P3 · medium
                    </SelectItem>
                    <SelectItem value="1" label="P4 · normal">
                      P4 · normal
                    </SelectItem>
                  </SelectContent>
                </Select>

                <View className="mt-2 border-t border-border pt-3">
                  <View className="flex-row items-center justify-between gap-3">
                    <View className="min-w-0 flex-1">
                      <Text className="font-sans-sb text-sm text-foreground">Smart add</Text>
                      <Text className="mt-0.5 font-sans text-xs text-muted-foreground">
                        Parse dates and labels from the note
                      </Text>
                    </View>
                    <Switch
                      checked={config.smartAdd}
                      onCheckedChange={(value) => void setSmartAdd(value)}
                    />
                  </View>
                  <Text className="mt-1 font-sans text-xs leading-5 text-dim">
                    {config.smartAdd
                      ? 'Todoist reads the first line for dates, #projects and /sections. Labels and priority come from Task defaults.'
                      : 'The first line is the title exactly as spoken.'}
                  </Text>
                </View>
              </View>
            </View>

            <View className="overflow-hidden rounded-lg border border-border bg-card">
              <View className="gap-1.5 px-3 py-3">
                <View className="flex-row items-center justify-between gap-3">
                  <View className="min-w-0 flex-1">
                    <Text className="font-sans-sb text-sm text-foreground">Attach audio</Text>
                    <Text className="mt-0.5 font-sans text-xs text-muted-foreground">
                      Upload the recording with the task
                    </Text>
                  </View>
                  <Switch
                    checked={config.attachAudio}
                    onCheckedChange={(value) => void setAttachAudio(value)}
                  />
                </View>
                <Text className="mt-1 font-sans text-xs leading-5 text-dim">
                  {config.attachAudio
                    ? 'Audio is uploaded to Todoist as a comment.'
                    : 'Audio stays on this phone.'}
                </Text>
              </View>
            </View>

            <View className="overflow-hidden rounded-lg border border-border bg-card">
              <View className="gap-1.5 px-3 py-3">
                <View className="flex-row items-center justify-between gap-3">
                  <View className="min-w-0 flex-1">
                    <Text className="font-sans-sb text-sm text-foreground">Send new notes</Text>
                    <Text className="mt-0.5 font-sans text-xs text-muted-foreground">
                      After transcription, automatically
                    </Text>
                  </View>
                  <Switch
                    checked={config.enabled}
                    onCheckedChange={(enabled) => void setEnabled(enabled)}
                  />
                </View>

                <View className="mt-2 border-t border-border pt-3">
                  <Text className="font-sans-sb text-xs text-muted-foreground">
                    Send notes since
                  </Text>
                  <Select
                    value={{ value: cutoffValue, label: cutoffLabel }}
                    onValueChange={(option) => void setCutoff(option)}>
                    <SelectTrigger className="mt-1.5">
                      <SelectValue placeholder="From when connected" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="now" label="From when connected">
                        From when connected
                      </SelectItem>
                      <SelectItem value="today" label="From today">
                        From today
                      </SelectItem>
                      <SelectItem value="pick" label="Pick a date…">
                        Pick a date…
                      </SelectItem>
                      <SelectItem value="all" label="All notes">
                        All notes
                      </SelectItem>
                    </SelectContent>
                  </Select>
                  <Text className="mt-1.5 font-sans text-xs leading-5 text-dim">
                    {cutoffCaption}
                  </Text>
                </View>
              </View>
            </View>

            {error ? (
              <Text className="font-sans text-xs leading-5 text-destructive">{error}</Text>
            ) : null}

            <Button
              variant="outline"
              onPress={() => setConfirming(true)}
              className="flex-row gap-2">
              <Icon as={Unplug} size={14} className="text-destructive" />
              <Text className="font-sans-md text-sm text-destructive">Disconnect</Text>
            </Button>
          </>
        ) : (
          <View className="gap-2 rounded-lg border border-border bg-card p-3">
            <Text className="font-sans-sb text-sm text-foreground">
              {tokenRefused ? 'Replace the token' : 'Personal API token'}
            </Text>
            <Text className="font-sans text-xs leading-5 text-muted-foreground">
              Todoist → Settings → Integrations → Developer.
            </Text>

            <Input
              value={token}
              onChangeText={setToken}
              placeholder="Paste the token"
              autoCapitalize="none"
              autoCorrect={false}
              secureTextEntry
              editable={busy !== 'connect'}
              className="mt-1"
            />

            <Button
              onPress={() => void connect()}
              disabled={!token.trim() || busy === 'connect'}
              className="mt-1">
              <Text className="font-sans-md text-sm">
                {busy === 'connect' ? 'Connecting…' : 'Connect'}
              </Text>
            </Button>

            <Pressable
              onPress={() => void Linking.openURL(DEVELOPER_URL)}
              accessibilityRole="link"
              className="mt-1 flex-row items-center gap-1 self-start py-1">
              <Text className="font-sans text-xs text-pop underline">
                Open Todoist developer settings
              </Text>
              <Icon as={ExternalLink} size={11} className="text-pop" />
            </Pressable>

            {error ? (
              <Text className="font-sans text-xs leading-5 text-destructive">{error}</Text>
            ) : null}
          </View>
        )}

        <Text className="font-sans text-xs leading-5 text-dim">
          {config?.attachAudio
            ? 'Audio is uploaded to Todoist with each task.'
            : 'Audio stays on this phone. A task carries the transcript only.'}
        </Text>
      </View>

      <Modal
        visible={pickingDate}
        transparent
        statusBarTranslucent
        animationType="fade"
        onRequestClose={() => setPickingDate(false)}>
        <View className="flex-1 justify-end">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close date picker"
            onPress={() => setPickingDate(false)}
            className="absolute inset-0"
            style={{ backgroundColor: 'rgba(0,0,0,0.34)' }}
          />
          <View className="rounded-t-[18px] border-t border-border bg-card px-3 pb-6 pt-3">
            <View className="mb-1 flex-row items-center justify-between">
              <Text className="font-sans-sb text-sm text-foreground">Send notes since</Text>
              <Button variant="ghost" size="sm" onPress={() => setPickingDate(false)}>
                <Text className="font-sans-md text-sm">Done</Text>
              </Button>
            </View>
            <DateTimePicker
              value={
                config && config.sinceEpoch > 0 ? new Date(config.sinceEpoch * 1000) : new Date()
              }
              mode="date"
              display="inline"
              themeVariant="dark"
              maximumDate={new Date()}
              onChange={(_, date) => {
                if (date) void chooseDate(date);
              }}
            />
          </View>
        </View>
      </Modal>

      <AlertDialog
        open={confirming}
        onOpenChange={(open) => {
          if (!open) setConfirming(false);
        }}>
        <AlertDialogContent className="rounded-lg border-border bg-card">
          <AlertDialogHeader>
            <AlertDialogTitle className="font-sans-sb text-lg text-foreground">
              Disconnect Todoist?
            </AlertDialogTitle>
            <AlertDialogDescription className="font-sans text-sm text-muted-foreground">
              The token is removed from this phone. Tasks already in Todoist stay there.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-md border-border">
              <Text className="font-sans-md text-sm">Cancel</Text>
            </AlertDialogCancel>
            <AlertDialogAction
              className="rounded-md bg-destructive"
              onPress={() => void disconnect()}>
              <Text className="font-sans-md text-sm text-destructive-foreground">Disconnect</Text>
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Screen>
  );
}

function startOfToday(): number {
  const now = new Date();
  return Math.floor(new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() / 1000);
}

function isStartOfDay(epochSec: number): boolean {
  const d = new Date(epochSec * 1000);
  return (
    epochSec === Math.floor(new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() / 1000)
  );
}

/* Todoist's API priority runs the opposite way to its P labels: 4 is P1. */
function priorityLabel(priority: number | null): string {
  if (priority === 4) return 'P1 · urgent';
  if (priority === 3) return 'P2 · high';
  if (priority === 2) return 'P3 · medium';
  if (priority === 1) return 'P4 · normal';
  return 'None';
}
