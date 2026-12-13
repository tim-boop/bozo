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
import { Progress } from '~/components/ui/progress';
import { RadioGroup, RadioGroupItem } from '~/components/ui/radio-group';
import { Text } from '~/components/ui/text';
import {
  ASR_MODELS,
  deleteModel,
  downloadModel,
  isModelDownloaded,
  modelById,
} from '~/src/notes/asr/models';
import { setActiveModelId } from '~/src/notes/asr/registry';
import { useDevice } from '~/src/state/device';
import { useFocusEffect } from 'expo-router';
import { Download, Trash2 } from 'lucide-react-native';
import * as React from 'react';
import { View } from 'react-native';

/* Every model the app can use, and its disk cost. The stub is a fallback, not a
 * choice; a deleted model can still be the stored id. */
const PICKABLE = ASR_MODELS.filter((m) => m.kind !== 'stub');

export default function TranscriptionScreen() {
  const { settings, update } = useDevice();
  const [ready, setReady] = React.useState<Record<string, boolean>>({});
  const [download, setDownload] = React.useState<{ id: string; percent: number } | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const refreshModels = React.useCallback(() => {
    const next: Record<string, boolean> = {};
    for (const model of PICKABLE) next[model.id] = isModelDownloaded(model.id);
    setReady(next);
  }, []);

  // A download finishes in the background of nothing - reload when the screen comes
  // back into view, so a model deleted elsewhere cannot linger as "Ready".
  useFocusEffect(
    React.useCallback(() => {
      refreshModels();
    }, [refreshModels])
  );

  const select = (id: string) => {
    if (!ready[id]) return;
    setActiveModelId(id);
    update({ asrModelId: id });
  };

  const downloadAndSelect = async (id: string) => {
    setError(null);
    setDownload({ id, percent: 0 });
    try {
      await downloadModel(id, (p) => setDownload({ id, percent: p.percent }));
      refreshModels();
      setActiveModelId(id);
      update({ asrModelId: id });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setDownload(null);
    }
  };

  /* Deleting the model in use returns the app to the stub, which is the only
   * state that cannot leave a note failing on a file that is not there. */
  const remove = (id: string) => {
    deleteModel(id);
    if (settings.asrModelId === id) {
      setActiveModelId('stub');
      update({ asrModelId: 'stub' });
    }
    refreshModels();
  };

  const active = modelById(settings.asrModelId);
  const activeReady = active !== null && active.kind !== 'stub' && ready[active.id] === true;
  const busy = download !== null;

  return (
    <Screen title="Transcription" sub="Runs on this phone; the panel only ever gets text." back>
      <View className="gap-3 px-[18px]">
        <View className="rounded-lg border border-border bg-card px-3 py-3">
          <View className="flex-row items-start justify-between gap-3">
            <View className="min-w-0 flex-1">
              <Text className="font-sans-md text-sm text-foreground">
                {activeReady && active ? active.label : 'No model selected'}
              </Text>
              <Text className="mt-1 font-sans text-xs leading-5 text-muted-foreground">
                {activeReady && active
                  ? active.detail
                  : 'Notes fall back to the built-in test engine, which echoes instead of transcribing. Download one below.'}
              </Text>
            </View>
            <Status tone={activeReady ? 'ok' : 'idle'}>{activeReady ? 'Ready' : 'Missing'}</Status>
          </View>

          <RadioGroup
            value={activeReady ? settings.asrModelId : ''}
            onValueChange={select}
            className="mt-4 gap-3 border-t border-border pt-3">
            {PICKABLE.map((model) => {
              const isReady = ready[model.id] === true;
              const isDownloading = download?.id === model.id;

              return (
                <View key={model.id} className="flex-row items-center justify-between gap-3">
                  <View className="min-w-0 flex-1 flex-row items-center gap-3">
                    <RadioGroupItem value={model.id} disabled={!isReady || busy} />
                    <View className="min-w-0 flex-1">
                      <Text className="font-sans-md text-sm text-foreground">{model.label}</Text>
                      <Text className="mt-0.5 font-sans text-xs text-muted-foreground">
                        {model.detail}
                      </Text>
                    </View>
                  </View>

                  {isReady ? (
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={busy}
                          className="rounded-md border-border px-2.5">
                          <Icon as={Trash2} size={14} className="text-foreground" />
                          <Text className="font-sans-md text-xs text-foreground">Delete</Text>
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent className="rounded-lg border-border bg-card">
                        <AlertDialogHeader>
                          <AlertDialogTitle className="font-sans-sb text-lg text-foreground">
                            Delete {model.label}?
                          </AlertDialogTitle>
                          <AlertDialogDescription className="font-sans text-sm leading-5 text-muted-foreground">
                            {Math.round(model.sizeBytes / 1_000_000)} MB is freed on this phone.{' '}
                            {settings.asrModelId === model.id
                              ? 'This is your current model. You’ll go back to the built-in test engine until you download one again.'
                              : 'Downloading it again is another ' +
                                Math.round(model.sizeBytes / 1_000_000) +
                                ' MB.'}
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel className="rounded-md border-border">
                            <Text className="font-sans-md text-sm">Cancel</Text>
                          </AlertDialogCancel>
                          <AlertDialogAction
                            className="rounded-md bg-destructive"
                            onPress={() => remove(model.id)}>
                            <Text className="font-sans-md text-sm text-destructive-foreground">
                              Delete
                            </Text>
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  ) : (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busy}
                      onPress={() => void downloadAndSelect(model.id)}
                      className="rounded-md border-border px-2.5">
                      <Icon as={Download} size={14} className="text-foreground" />
                      <Text className="font-sans-md text-xs text-foreground">
                        {isDownloading ? `${Math.round(download?.percent ?? 0)}%` : 'Download'}
                      </Text>
                    </Button>
                  )}
                </View>
              );
            })}
          </RadioGroup>

          {download ? (
            <View className="mt-3 gap-1.5">
              <Progress
                value={download.percent}
                className="h-1 rounded-none bg-secondary"
                indicatorClassName="bg-pop"
              />
              <Text className="font-sans text-xs text-muted-foreground">
                Downloading {modelById(download.id)?.label ?? download.id},{' '}
                {Math.round(download.percent)}%
              </Text>
            </View>
          ) : null}

          {error ? (
            <Text className="mt-3 font-sans text-xs leading-5 text-destructive">{error}</Text>
          ) : null}
        </View>
      </View>
    </Screen>
  );
}
