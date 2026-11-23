import { Screen, Section } from '~/components/screen';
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

/* Every model the app can use, and the disk each one costs. The built-in stub is
 * hidden: it echoes rather than transcribes, so it is a fallback for a phone with
 * nothing downloaded, never a choice. Its id can still be the stored selection
 * after a delete, which is what the "no model" line below reports. */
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
    }, [refreshModels]),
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
    <Screen title="Transcription" back>
      <Section label="Model">
        <Card className="gap-0 rounded-lg border border-border bg-card p-4">
          <View className="flex-row items-center justify-between gap-3">
            <View className="flex-1">
              <Text className="font-mono-md text-base text-foreground">
                {activeReady && active ? active.label : 'No model selected'}
              </Text>
              <Text className="mt-1 font-mono text-xs leading-5 text-muted-foreground">
                {activeReady && active
                  ? active.detail
                  : 'Notes fall back to the built-in test engine, which echoes instead of transcribing. Download one below.'}
              </Text>
            </View>
            <Badge variant="outline" className="rounded-sm px-2">
              <Text className="font-mono-md text-xs uppercase tracking-label">
                {activeReady ? 'Ready' : 'Missing'}
              </Text>
            </Badge>
          </View>

          <RadioGroup value={activeReady ? settings.asrModelId : ''} onValueChange={select} className="mt-5 gap-4">
            {PICKABLE.map((model) => {
              const isReady = ready[model.id] === true;
              const isDownloading = download?.id === model.id;

              return (
                <View key={model.id} className="flex-row items-center justify-between gap-3">
                  <View className="flex-1 flex-row items-center gap-3">
                    <RadioGroupItem value={model.id} disabled={!isReady || busy} />
                    <View className="flex-1">
                      <Text className="font-mono-md text-sm text-foreground">{model.label}</Text>
                      <Text className="mt-1 font-mono text-xs text-muted-foreground">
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
                          className="rounded-md border-border px-3">
                          <Icon as={Trash2} size={14} className="text-foreground" />
                          <Text className="font-mono-md text-xs uppercase tracking-label text-foreground">
                            Delete
                          </Text>
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent className="rounded-lg border-border bg-card">
                        <AlertDialogHeader>
                          <AlertDialogTitle className="font-mono-bd text-lg text-foreground">
                            Delete {model.label}?
                          </AlertDialogTitle>
                          <AlertDialogDescription className="font-mono text-sm text-muted-foreground">
                            {Math.round(model.sizeBytes / 1_000_000)} MB is freed on this
                            phone. {settings.asrModelId === model.id
                              ? 'This is your current model — you’ll go back to the built-in test engine until you download one again.'
                              : 'Downloading it again is another ' +
                                Math.round(model.sizeBytes / 1_000_000) +
                                ' MB.'}
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel className="rounded-md border-border">
                            <Text className="font-mono-md text-sm">Cancel</Text>
                          </AlertDialogCancel>
                          <AlertDialogAction
                            className="rounded-md bg-pop"
                            onPress={() => remove(model.id)}>
                            <Text className="font-mono-md text-sm text-pop-foreground">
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
                      className="rounded-md border-border">
                      <Icon as={Download} size={14} className="text-foreground" />
                      <Text className="font-mono-md text-xs uppercase tracking-label text-foreground">
                        {isDownloading ? `${Math.round(download?.percent ?? 0)}%` : 'Download'}
                      </Text>
                    </Button>
                  )}
                </View>
              );
            })}
          </RadioGroup>

          {download ? (
            <View className="mt-4 gap-2">
              <Progress
                value={download.percent}
                className="h-1 rounded-none bg-secondary"
                indicatorClassName="bg-foreground"
              />
              <Text className="font-mono text-xs text-muted-foreground">
                Downloading {modelById(download.id)?.label ?? download.id} ·{' '}
                {Math.round(download.percent)}%
              </Text>
            </View>
          ) : null}

          {error ? (
            <Text className="mt-3 font-mono text-xs leading-5 text-destructive">{error}</Text>
          ) : null}
        </Card>
      </Section>
    </Screen>
  );
}
