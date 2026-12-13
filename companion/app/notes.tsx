import { NoteSheet } from '~/components/note-sheet';
import { NotesHeatmap } from '~/components/notes-heatmap';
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
} from '~/components/ui/alert-dialog';
import { Button } from '~/components/ui/button';
import { Icon } from '~/components/ui/icon';
import { Text } from '~/components/ui/text';
import { noteDayLabel, noteStamp } from '~/lib/format';
import { bestStreak, countsByDay, currentStreak } from '~/lib/notes-history';
import { cn } from '~/lib/utils';
import { deliverNoteNow, resendNote, sweepTodoist } from '~/src/integrations/todoist/deliver';
import { loadTodoistConfig, loadTodoistToken } from '~/src/integrations/todoist/store';
import { retranscribeNote } from '~/src/notes/actions';
import {
  countsByDay as activityCountsByDay,
  hasActivity,
  type ActivityLedger,
} from '~/src/notes/activity';
import { loadActivity } from '~/src/notes/activity-store';
import { isModelDownloaded, modelById } from '~/src/notes/asr/models';
import { deleteNote, loadNotes } from '~/src/notes/store';
import type { VoiceNote } from '~/src/notes/types';
import { useDevice } from '~/src/state/device';
import * as Clipboard from 'expo-clipboard';
import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useFocusEffect, useRouter } from 'expo-router';
import {
  AlertCircle,
  Check,
  ChevronRight,
  CircleCheck,
  Clock3,
  Copy,
  ListTodo,
  Trash2,
  X,
} from 'lucide-react-native';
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
  const { ready, settings } = useDevice();
  const router = useRouter();
  const [notes, setNotes] = React.useState<VoiceNote[]>([]);
  const [activity, setActivity] = React.useState<ActivityLedger | null>(null);
  const [sheetNoteId, setSheetNoteId] = React.useState<string | null>(null);
  const [playingId, setPlayingId] = React.useState<string | null>(null);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [sendingId, setSendingId] = React.useState<string | null>(null);
  const [sendingBatch, setSendingBatch] = React.useState(false);
  const [todoistReady, setTodoistReady] = React.useState(false);
  const [selected, setSelected] = React.useState<string[]>([]);
  const [copied, setCopied] = React.useState(false);
  const [confirming, setConfirming] = React.useState(false);
  /* Null until the first read, so a missing model cannot flash during boot. */
  const [hasModel, setHasModel] = React.useState<boolean | null>(null);
  const player = useAudioPlayer();
  const playerStatus = useAudioPlayerStatus(player);

  const groups = React.useMemo(() => groupByDay(notes), [notes]);
  /* An empty ledger is not a finished year: fall back to the notes so a lost or
   * never-seeded ledger cannot blank the chart while notes still exist. */
  const counts = React.useMemo(
    () =>
      activity && hasActivity(activity)
        ? new Map(Object.entries(activityCountsByDay(activity)))
        : countsByDay(notes),
    [activity, notes]
  );
  const streak = React.useMemo(() => currentStreak(counts), [counts]);
  const best = React.useMemo(() => bestStreak(counts), [counts]);
  const todayCount = React.useMemo(
    () => notes.filter((n) => noteDayLabel(n.createdAtEpoch) === 'Today').length,
    [notes]
  );
  const summary = React.useMemo(() => {
    if (notes.length === 0) return 'No notes yet; hold Button B to record one.';
    const today = notes.filter((n) => noteDayLabel(n.createdAtEpoch) === 'Today');
    if (today.length > 0) {
      return `${today.length} ${today.length === 1 ? 'note' : 'notes'} today, the latest at ${
        noteStamp(today[0]!.createdAtEpoch).time
      }.`;
    }
    const last = notes[0]!;
    return `Last note ${noteDayLabel(last.createdAtEpoch)} at ${noteStamp(last.createdAtEpoch).time}.`;
  }, [notes]);

  const sheetNote = React.useMemo(
    () => notes.find((note) => note.id === sheetNoteId) ?? null,
    [notes, sheetNoteId]
  );
  const sheetDuration = sheetNote ? Math.max(0, sheetNote.durationMs / 1000) : 0;
  const sheetElapsed = sheetNote && playingId === sheetNote.id ? playerStatus.currentTime : 0;
  const sheetProgress =
    sheetNote && playingId === sheetNote.id && sheetDuration > 0
      ? Math.min(1, Math.max(0, sheetElapsed / sheetDuration))
      : 0;

  const selecting = selected.length > 0;
  const picked = React.useMemo(() => new Set(selected), [selected]);
  /* Display order, not tap order: a copied batch should read the way the page reads. */
  const selectedNotes = React.useMemo(
    () => notes.filter((note) => picked.has(note.id)),
    [notes, picked]
  );
  const sendableSelected = React.useMemo(
    () =>
      selectedNotes.filter(
        (note) =>
          note.status === 'ready' &&
          note.transcript.trim().length > 0 &&
          (note.todoist?.status !== 'sent' || note.todoist.audio?.status === 'failed')
      ),
    [selectedNotes]
  );

  React.useEffect(() => {
    void setAudioModeAsync({
      playsInSilentMode: true,
      shouldRouteThroughEarpiece: false,
    });
  }, []);

  /* One player: pause before seeking, or playWhenReady replays the finished note.
   * The sheet stays open so it can be replayed. */
  React.useEffect(() => {
    if (!playerStatus.didJustFinish) return;
    player.pause();
    void player.seekTo(0);
    setPlayingId(null);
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
    const nextNotes = await loadNotes();
    const nextActivity = await loadActivity();
    setNotes(nextNotes);
    setActivity(nextActivity);
  }, []);

  /* The model can change in Settings while this screen is in the stack. */
  const readModel = React.useCallback(() => {
    if (!ready) return;
    const model = modelById(settings.asrModelId);
    setHasModel(model !== null && model.kind !== 'stub' && isModelDownloaded(model.id));
  }, [ready, settings.asrModelId]);

  useFocusEffect(
    React.useCallback(() => {
      let alive = true;
      const run = async () => {
        const nextNotes = await loadNotes();
        const nextActivity = await loadActivity();
        if (alive) {
          setNotes(nextNotes);
          setActivity(nextActivity);
        }
      };
      readModel();
      void run();
      void Promise.all([loadTodoistConfig(), loadTodoistToken()]).then(([config, token]) => {
        if (alive) setTodoistReady(!!config && !!token);
      });
      /* Once per arrival, not every poll: a refused token must not become a
       * request every five seconds. */
      void sweepTodoist().then(run, run);
      const timer = setInterval(() => {
        readModel();
        void run();
      }, RELOAD_MS);
      return () => {
        alive = false;
        clearInterval(timer);
        player.pause();
        setPlayingId(null);
        setSheetNoteId(null);
        setSelected([]);
      };
    }, [player, readModel])
  );

  const openSheet = (note: VoiceNote) => {
    setSheetNoteId(note.id);
    player.replace({ uri: note.wavUri });
    player.play();
    setPlayingId(note.id);
  };

  const toggleSheetPlay = () => {
    if (!sheetNote) return;
    if (playingId === sheetNote.id) {
      if (playerStatus.playing) player.pause();
      else player.play();
      return;
    }
    player.replace({ uri: sheetNote.wavUri });
    player.play();
    setPlayingId(sheetNote.id);
  };

  const closeSheet = React.useCallback(() => {
    player.pause();
    void player.seekTo(0);
    setPlayingId(null);
    setSheetNoteId(null);
  }, [player]);

  const startSelecting = (note: VoiceNote) => {
    player.pause();
    setPlayingId(null);
    setSheetNoteId(null);
    setCopied(false);
    setSelected([note.id]);
  };

  const toggleSelected = (note: VoiceNote) => {
    setCopied(false);
    setSelected((current) =>
      current.includes(note.id) ? current.filter((id) => id !== note.id) : [...current, note.id]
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
      selectedNotes.length === 1 ? 'Copied' : `Copied ${selectedNotes.length} notes`
    );
    setTimeout(() => setCopied(false), COPIED_MS);
  };

  const retranscribe = async (note: VoiceNote) => {
    setBusyId(note.id);
    try {
      await retranscribeNote(note.id);
      await sweepTodoist();
      await reload();
    } finally {
      setBusyId(null);
    }
  };

  const sendNow = async (note: VoiceNote) => {
    setSendingId(note.id);
    try {
      await deliverNoteNow(note.id);
      await reload();
    } catch {
      // The note's own delivery state is the report; a write failure is not.
    } finally {
      setSendingId(null);
    }
  };

  const resendNow = async (note: VoiceNote) => {
    setSendingId(note.id);
    try {
      await resendNote(note.id);
      await reload();
    } catch {
      // A failed resend leaves the note's own state as the report.
    } finally {
      setSendingId(null);
    }
  };

  const sendSelected = async () => {
    if (!todoistReady || sendableSelected.length === 0) return;

    setSendingBatch(true);
    try {
      for (const note of sendableSelected) {
        try {
          await deliverNoteNow(note.id);
        } catch {
          // One bad note must not stop the batch.
        }
      }
      await reload();
    } finally {
      setSendingBatch(false);
      setSelected([]);
    }
  };

  const removeSelected = async () => {
    const ids = selected;
    setConfirming(false);
    setSelected([]);
    player.pause();
    setPlayingId(null);
    setSheetNoteId(null);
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
    openSheet(note);
  };

  return (
    <>
      <Screen
        title="Notes"
        sub={selecting ? undefined : summary}
        titleElement={
          selecting ? (
            <SelectionBar
              count={selected.length}
              sendableCount={sendableSelected.length}
              copied={copied}
              sending={sendingBatch}
              canSend={todoistReady && sendableSelected.length > 0}
              onCancel={() => setSelected([])}
              onSend={() => void sendSelected()}
              onCopy={() => void copySelected()}
              onDelete={() => setConfirming(true)}
            />
          ) : undefined
        }
        onRefresh={reload}>
        {!selecting ? (
          <View className="gap-3 px-[18px]">
            {hasModel === false ? (
              <Pressable
                onPress={() => router.push('/settings/transcription')}
                accessibilityRole="button"
                accessibilityLabel="No transcription model. Open transcription settings."
                className="flex-row items-center gap-3 rounded-lg border border-border bg-card px-3 py-2.5">
                <View className="min-w-0 flex-1">
                  <Status tone="warn">No transcription model</Status>
                  <Text className="mt-1 font-sans text-xs leading-5 text-muted-foreground">
                    Notes use the built-in test engine. Tap to download one.
                  </Text>
                </View>
                <Icon as={ChevronRight} size={13} className="text-dim" />
              </Pressable>
            ) : null}

            <View className="flex-row items-end gap-6">
              <View>
                <Text className="font-display text-[32px] leading-[34px] text-pop">{streak}</Text>
                <Text className="mt-1 font-sans text-xs text-muted-foreground">Day streak</Text>
              </View>
              <View>
                <Text className="font-display text-[32px] leading-[34px] text-foreground">
                  {best}
                </Text>
                <Text className="mt-1 font-sans text-xs text-muted-foreground">Best run</Text>
              </View>
              <Text className="ml-auto pb-1 text-right font-mono text-xs text-dim">
                {todayCount} today
              </Text>
            </View>

            <NotesHeatmap counts={counts} streak={streak} best={best} />
          </View>
        ) : null}

        {notes.length === 0 ? (
          <View className="px-[18px]">
            <View className="rounded-lg border border-border bg-card px-3 py-4">
              <Text className="font-sans text-sm leading-5 text-muted-foreground">
                Hold Button B on your display to record one. It appears here after the next
                connection, with the transcript already sent back to the panel.
              </Text>
            </View>
          </View>
        ) : (
          <View className="gap-3">
            {groups.map((group) => (
              <View key={group.label} className="px-[18px]">
                <View className="mb-1 flex-row items-baseline justify-between">
                  <Text className="font-sans-sb text-xs text-muted-foreground">{group.label}</Text>
                  <Text className="font-mono text-[10.5px] text-dim">{group.notes.length}</Text>
                </View>
                <View>
                  {group.notes.map((note, index) => (
                    <NoteRow
                      key={note.id}
                      note={note}
                      first={index === 0}
                      selecting={selecting}
                      selected={picked.has(note.id)}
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
              <AlertDialogTitle className="font-sans-sb text-lg text-foreground">
                {selected.length === 1 ? 'Delete this note?' : `Delete ${selected.length} notes?`}
              </AlertDialogTitle>
              <AlertDialogDescription className="font-sans text-sm text-muted-foreground">
                You cannot recover deleted notes.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel className="rounded-md border-border">
                <Text className="font-sans-md text-sm">Cancel</Text>
              </AlertDialogCancel>
              <AlertDialogAction
                className="rounded-md bg-destructive"
                onPress={() => void removeSelected()}>
                <Text className="font-sans-md text-sm text-destructive-foreground">Delete</Text>
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </Screen>

      {sheetNote ? (
        <NoteSheet
          note={sheetNote}
          playing={playingId === sheetNote.id && playerStatus.playing}
          progress={sheetProgress}
          onTogglePlay={toggleSheetPlay}
          onClose={closeSheet}
          sending={sendingId === sheetNote.id}
          onSend={() => void sendNow(sheetNote)}
          onResend={() => void resendNow(sheetNote)}
          canSendToTodoist={todoistReady}
        />
      ) : null}
    </>
  );
}

/* Replaces the title while a selection exists: the mode has to be visible, and the
 * place a title came from is the place the user is already looking at. */
function SelectionBar({
  count,
  sendableCount,
  copied,
  sending,
  canSend,
  onCancel,
  onSend,
  onCopy,
  onDelete,
}: {
  count: number;
  sendableCount: number;
  copied: boolean;
  sending: boolean;
  canSend: boolean;
  onCancel: () => void;
  onSend: () => void;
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

      <Text className="font-sans-md text-sm text-foreground">
        {sending ? 'Sending…' : copied ? 'Copied' : `${count} selected`}
      </Text>

      <View className="flex-1" />

      <Button
        variant="ghost"
        size="icon"
        accessibilityLabel={`Send ${sendableCount} notes to Todoist`}
        accessibilityHint="Sends notes that are not already in Todoist"
        disabled={!canSend || sending}
        onPress={onSend}
        className="h-9 w-9">
        <Icon
          as={ListTodo}
          size={16}
          className={cn('text-foreground', (!canSend || sending) && 'opacity-50')}
        />
      </Button>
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

/* One note: when it was said and what was said. Tap opens the sheet; hold starts
 * a selection. A failed transcription retries on tap. */
function NoteRow({
  note,
  first,
  selecting,
  selected,
  busy,
  onPress,
  onSelect,
}: {
  note: VoiceNote;
  first: boolean;
  selecting: boolean;
  selected: boolean;
  busy: boolean;
  onPress: () => void;
  onSelect: () => void;
}) {
  const stamp = noteStamp(note.createdAtEpoch);
  const failed = note.status === 'error';
  const transcribing = note.status === 'transcribing';
  const text = note.transcript.trim();
  const delivery = note.todoist;
  const deliveryPhrase =
    delivery?.status === 'sent'
      ? delivery.audio
        ? delivery.audio.status === 'attached'
          ? 'Sent to Todoist with audio.'
          : delivery.audio.status === 'failed'
            ? 'Sent to Todoist; audio not attached.'
            : 'Sent to Todoist; attaching audio.'
        : 'Sent to Todoist.'
      : delivery?.status === 'failed'
        ? 'Not sent to Todoist.'
        : delivery
          ? 'Waiting to send to Todoist.'
          : '';

  const body = failed
    ? 'Transcription failed, tap to try again'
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
        accessibilityLabel={`${stamp.time}. ${body}${deliveryPhrase ? ` ${deliveryPhrase}` : ''}`}
        accessibilityHint={
          selecting
            ? 'Adds this note to the selection'
            : 'Opens the note player. Hold to select notes.'
        }
        style={({ pressed }) => (pressed ? { opacity: 0.55 } : undefined)}
        className={cn(
          'flex-row items-center gap-2 py-2.5',
          selected && 'bg-secondary',
          !first && 'border-t border-border'
        )}>
        <View className="w-[46px]">
          {selecting ? (
            <View className="items-center">
              {selected ? <Icon as={Check} size={15} className="text-foreground" /> : null}
            </View>
          ) : (
            <Text className="font-mono text-xs text-dim">{stamp.time}</Text>
          )}
        </View>

        <View className="min-w-0 flex-1">
          <Text className={cn('font-sans text-sm leading-[18px]', tone)}>{body}</Text>
        </View>

        {delivery ? (
          <Icon
            as={
              delivery.status === 'sent'
                ? CircleCheck
                : delivery.status === 'failed'
                  ? AlertCircle
                  : Clock3
            }
            size={12}
            className={
              delivery.status === 'sent'
                ? 'text-success'
                : delivery.status === 'failed'
                  ? 'text-destructive'
                  : 'text-dim'
            }
          />
        ) : null}
        {failed ? (
          <Icon as={AlertCircle} size={12} className="text-destructive" />
        ) : (
          <Icon as={ChevronRight} size={12} className="text-dim" />
        )}
      </Pressable>
    </Animated.View>
  );
}
