import { NoteWaveform } from '~/components/note-waveform';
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
} from '~/components/ui/alert-dialog';
import { Button } from '~/components/ui/button';
import { Card } from '~/components/ui/card';
import { Icon } from '~/components/ui/icon';
import { Text } from '~/components/ui/text';
import { noteDayLabel, noteStamp } from '~/lib/format';
import { cn } from '~/lib/utils';
import { retranscribeNote } from '~/src/notes/actions';
import { isModelDownloaded, modelById } from '~/src/notes/asr/models';
import { deleteNote, loadNotes } from '~/src/notes/store';
import type { VoiceNote } from '~/src/notes/types';
import { useDevice } from '~/src/state/device';
import * as Clipboard from 'expo-clipboard';
import {
  setAudioModeAsync,
  useAudioPlayer,
  useAudioPlayerStatus,
} from 'expo-audio';
import { useFocusEffect, useRouter } from 'expo-router';
import { Check, Copy, Trash2, X } from 'lucide-react-native';
import * as React from 'react';
import { AccessibilityInfo, BackHandler, Pressable, View } from 'react-native';
import Animated, { LinearTransition, ReduceMotion } from 'react-native-reanimated';

/* The link writes notes in another JS context (or with no UI at all), so this
 * screen re-reads storage rather than trusting anything it already has. */
const RELOAD_MS = 5000;

/* Long enough to read, short enough not to feel stuck. */
const COPIED_MS = 1200;

/* The registry accordion's own transition, reused so opening a note and opening an
 * accordion are the same motion. Linear, 200ms, and it yields to Reduce Motion. */
const OPEN = LinearTransition.duration(200).reduceMotion(ReduceMotion.System);

type NoteGroup = { label: string; notes: VoiceNote[] };

/** Newest first, split where the day label changes - the label is the only thing
 * on screen that says when, so it is derived from the note, not from a stamp. */
function groupByDay(notes: VoiceNote[]): NoteGroup[] {
  const groups: NoteGroup[] = [];
  for (const note of notes) {
    const label = noteDayLabel(note.createdAtEpoch);
    const last = groups[groups.length - 1];
    if (last?.label === label) last.notes.push(note);
    else groups.push({ label, notes: [note] });
  }
  return groups;
}

export default function NotesScreen() {
  const { settings } = useDevice();
  const router = useRouter();
  const [notes, setNotes] = React.useState<VoiceNote[]>([]);
  const [activeId, setActiveId] = React.useState<string | null>(null);
  const [playingId, setPlayingId] = React.useState<string | null>(null);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [selected, setSelected] = React.useState<string[]>([]);
  const [copied, setCopied] = React.useState(false);
  const [confirming, setConfirming] = React.useState(false);
  /* Null until the first read, so the warning cannot flash on launch while the
   * settings document is still loading. */
  const [hasModel, setHasModel] = React.useState<boolean | null>(null);
  const player = useAudioPlayer();
  const playerStatus = useAudioPlayerStatus(player);

  const groups = React.useMemo(() => groupByDay(notes), [notes]);
  const selecting = selected.length > 0;
  const picked = React.useMemo(() => new Set(selected), [selected]);
  /* Display order, not tap order: a copied batch should read the way the page reads. */
  const selectedNotes = React.useMemo(
    () => notes.filter((note) => picked.has(note.id)),
    [notes, picked],
  );

  React.useEffect(() => {
    void setAudioModeAsync({
      playsInSilentMode: true,
      shouldRouteThroughEarpiece: false,
    });
  }, []);

  /* One player, so a finished note rewinds and forgets itself: leaving the line at
   * the end would make the next tap look like it did nothing. Pause before the
   * seek - playWhenReady survives the end, so seeking on its own replays the note. */
  React.useEffect(() => {
    if (!playerStatus.didJustFinish) return;
    player.pause();
    void player.seekTo(0);
    setPlayingId(null);
    setActiveId(null);
  }, [player, playerStatus.didJustFinish]);

  /* Back leaves the picker before it leaves the screen. */
  React.useEffect(() => {
    if (!selecting) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setSelected([]);
      return true;
    });
    return () => sub.remove();
  }, [selecting]);

  const reload = React.useCallback(async () => {
    setNotes(await loadNotes());
  }, []);

  /* The model can change elsewhere now, so it is re-read on focus and on the same
   * timer as the notes rather than trusted from a mount-time read. */
  const readModel = React.useCallback(() => {
    const model = modelById(settings.asrModelId);
    setHasModel(model !== null && model.kind !== 'stub' && isModelDownloaded(model.id));
  }, [settings.asrModelId]);

  useFocusEffect(
    React.useCallback(() => {
      let alive = true;
      const run = async () => {
        const next = await loadNotes();
        if (alive) setNotes(next);
      };
      readModel();
      void run();
      const timer = setInterval(() => {
        readModel();
        void run();
      }, RELOAD_MS);
      return () => {
        alive = false;
        clearInterval(timer);
        player.pause();
        setPlayingId(null);
        setActiveId(null);
        setSelected([]);
      };
    }, [player, readModel]),
  );

  /* The note that was tapped opens its band and plays; tapping it again pauses and
   * leaves the band where it is, because the position is the thing worth keeping. */
  const togglePlay = (note: VoiceNote) => {
    setActiveId(note.id);
    if (playingId === note.id) {
      if (playerStatus.playing) player.pause();
      else player.play();
      return;
    }
    player.replace({ uri: note.wavUri });
    player.play();
    setPlayingId(note.id);
  };

  const startSelecting = (note: VoiceNote) => {
    player.pause();
    setPlayingId(null);
    setActiveId(null);
    setCopied(false);
    setSelected([note.id]);
  };

  const toggleSelected = (note: VoiceNote) => {
    setCopied(false);
    setSelected((current) =>
      current.includes(note.id)
        ? current.filter((id) => id !== note.id)
        : [...current, note.id],
    );
  };

  const copySelected = async () => {
    const text = selectedNotes
      .map((note) => note.transcript.trim())
      .filter(Boolean)
      .join('\n\n');
    if (!text) return;
    await Clipboard.setStringAsync(text);
    setCopied(true);
    AccessibilityInfo.announceForAccessibility(
      selectedNotes.length === 1 ? 'Copied' : `Copied ${selectedNotes.length} notes`,
    );
    setTimeout(() => setCopied(false), COPIED_MS);
  };

  const retranscribe = async (note: VoiceNote) => {
    setBusyId(note.id);
    try {
      await retranscribeNote(note.id);
      await reload();
    } finally {
      setBusyId(null);
    }
  };

  const removeSelected = async () => {
    const ids = selected;
    setConfirming(false);
    setSelected([]);
    player.pause();
    setPlayingId(null);
    setActiveId(null);
    for (const id of ids) await deleteNote(id);
    await reload();
  };

  const onPressNote = (note: VoiceNote) => {
    if (selecting) {
      toggleSelected(note);
      return;
    }
    if (note.status === 'error') {
      void retranscribe(note);
      return;
    }
    togglePlay(note);
  };

  const progressOf = (note: VoiceNote): number => {
    if (playingId !== note.id || !(playerStatus.duration > 0)) return 0;
    return playerStatus.currentTime / playerStatus.duration;
  };

  return (
    <Screen
      title="Notes"
      titleElement={
        selecting ? (
          <SelectionBar
            count={selected.length}
            copied={copied}
            onCancel={() => setSelected([])}
            onCopy={() => void copySelected()}
            onDelete={() => setConfirming(true)}
          />
        ) : undefined
      }
      onRefresh={reload}>
      {hasModel === false ? (
        <Section>
          <Card className="gap-0 rounded-lg border border-border bg-card p-4">
            <View className="flex-row items-center gap-3">
              <View className="flex-1">
                <Text className="font-mono-md text-sm text-foreground">
                  No transcription model
                </Text>
                <Text className="mt-1 font-mono text-xs leading-5 text-muted-foreground">
                  Notes fall back to the built-in test engine until you pick one.
                </Text>
              </View>
              <Button
                variant="outline"
                onPress={() => router.push('/settings/transcription')}
                className="h-9 rounded-md border-border px-4">
                <Text className="font-mono-md text-xs uppercase tracking-label text-foreground">
                  Set up
                </Text>
              </Button>
            </View>
          </Card>
        </Section>
      ) : null}

      {notes.length === 0 ? (
        <Section>
          <Text className="font-mono text-sm leading-5 text-muted-foreground">
            Hold Button B on your display to record one. It appears here after the
            next connection, with the transcript already sent back to the panel. Tap
            a note to play it, hold one to select it for copying or deleting.
          </Text>
        </Section>
      ) : (
        <View className="gap-5">
          {groups.map((group) => (
            <View key={group.label} className="px-6">
              <View className="mb-2 flex-row items-baseline justify-between">
                <SectionLabel>{group.label}</SectionLabel>
                <Text className="font-mono text-xs text-muted-foreground">
                  {group.notes.length}
                </Text>
              </View>

              <View className="overflow-hidden rounded-lg border border-border">
                {group.notes.map((note, index) => (
                  <NoteRow
                    key={note.id}
                    note={note}
                    first={index === 0}
                    selecting={selecting}
                    selected={picked.has(note.id)}
                    active={!selecting && activeId === note.id}
                    playing={playingId === note.id && playerStatus.playing}
                    progress={progressOf(note)}
                    busy={busyId === note.id}
                    onPress={() => onPressNote(note)}
                    onSelect={() => startSelecting(note)}
                  />
                ))}
              </View>
            </View>
          ))}
        </View>
      )}

      <AlertDialog
        open={confirming}
        onOpenChange={(open) => {
          if (!open) setConfirming(false);
        }}>
        <AlertDialogContent className="rounded-lg border-border bg-card">
          <AlertDialogHeader>
            <AlertDialogTitle className="font-mono-bd text-lg text-foreground">
              {selected.length === 1
                ? 'Are you sure you want to delete?'
                : `Are you sure you want to delete ${selected.length} notes?`}
            </AlertDialogTitle>
            <AlertDialogDescription className="font-mono text-sm text-muted-foreground">
              You cannot recover deleted notes.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-md border-border">
              <Text className="font-mono-md text-sm">Cancel</Text>
            </AlertDialogCancel>
            <AlertDialogAction className="rounded-md bg-pop" onPress={() => void removeSelected()}>
              <Text className="font-mono-md text-sm text-pop-foreground">Delete</Text>
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Screen>
  );
}

/* Replaces the title while a selection exists: the mode has to be visible, and the
 * place a title came from is the place the user is already looking at. */
function SelectionBar({
  count,
  copied,
  onCancel,
  onCopy,
  onDelete,
}: {
  count: number;
  copied: boolean;
  onCancel: () => void;
  onCopy: () => void;
  onDelete: () => void;
}) {
  return (
    <View className="flex-row items-center gap-2">
      <Button
        variant="ghost"
        size="icon"
        accessibilityLabel="Cancel selection"
        onPress={onCancel}
        className="-ml-3 h-9 w-9">
        <Icon as={X} size={16} className="text-foreground" />
      </Button>

      <Text className="font-mono-md text-xs uppercase tracking-label text-foreground">
        {copied ? 'Copied' : `${count} selected`}
      </Text>

      <View className="flex-1" />

      <Button
        variant="ghost"
        size="icon"
        accessibilityLabel="Copy selected notes"
        onPress={onCopy}
        className="h-9 w-9">
        <Icon as={Copy} size={16} className="text-foreground" />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        accessibilityLabel="Delete selected notes"
        onPress={onDelete}
        className="-mr-3 h-9 w-9">
        <Icon as={Trash2} size={16} className="text-destructive" />
      </Button>
    </View>
  );
}

/* One note: when it was said, what was said, and - only while it is the open note -
 * the recording. Tap plays and opens the band; hold starts a selection, because the
 * row carries no other control and a menu nobody can see is worse than a mode. A
 * note whose transcription failed has nothing to read, so its tap retries instead. */
function NoteRow({
  note,
  first,
  selecting,
  selected,
  active,
  playing,
  progress,
  busy,
  onPress,
  onSelect,
}: {
  note: VoiceNote;
  first: boolean;
  selecting: boolean;
  selected: boolean;
  active: boolean;
  playing: boolean;
  progress: number;
  busy: boolean;
  onPress: () => void;
  onSelect: () => void;
}) {
  const stamp = noteStamp(note.createdAtEpoch);
  const failed = note.status === 'error';
  const transcribing = note.status === 'transcribing';
  const text = note.transcript.trim();

  const body = failed
    ? 'Transcription failed — tap to try again'
    : busy
      ? 'Trying again…'
      : transcribing
        ? 'Transcribing…'
        : text || 'No speech detected';

  const tone = failed
    ? 'text-destructive'
    : !text || transcribing || busy
      ? 'text-muted-foreground'
      : 'text-foreground';

  return (
    <Animated.View layout={OPEN}>
      <Pressable
        onPress={onPress}
        onLongPress={onSelect}
        delayLongPress={400}
        accessibilityRole={selecting ? 'checkbox' : 'button'}
        accessibilityState={selecting ? { checked: selected } : undefined}
        accessibilityLabel={`${stamp.time}. ${body}`}
        accessibilityHint={
          selecting ? 'Adds this note to the selection' : 'Plays the note. Hold to select notes.'
        }
        style={({ pressed }) => (pressed ? { opacity: 0.55 } : undefined)}
        className={cn(
          'flex-row gap-2.5 px-3 py-3',
          selected && 'bg-secondary',
          !first && 'border-t border-border',
        )}>
        <View className="w-11">
          {selecting ? (
            <View className="items-center pt-0.5">
              {selected ? (
                <Icon as={Check} size={15} className="text-foreground" />
              ) : null}
            </View>
          ) : (
            <Text className="pt-0.5 font-mono text-xs text-muted-foreground">
              {stamp.time}
            </Text>
          )}
        </View>

        <View className="flex-1">
          <Text className={cn('font-mono text-sm leading-5', tone)}>{body}</Text>
          {active ? (
            <View className="pt-2">
              <NoteWaveform
                peaks={note.peaks ?? []}
                playing={playing}
                progress={progress}
                height={16}
              />
            </View>
          ) : null}
        </View>
      </Pressable>
    </Animated.View>
  );
}
