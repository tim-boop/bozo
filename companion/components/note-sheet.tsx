import { NoteSparkline } from '~/components/note-sparkline';
import { Button } from '~/components/ui/button';
import { Icon } from '~/components/ui/icon';
import { Text } from '~/components/ui/text';
import { noteDayLabel, noteStamp } from '~/lib/format';
import type { VoiceNote } from '~/src/notes/types';
import { ExternalLink, ListTodo } from 'lucide-react-native';
import * as React from 'react';
import { Linking, Modal, Pressable, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  Easing,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/* The note lifts into a paper sheet over the dimmed list, with the transcript and
 * one drawn waveform. */
export function NoteSheet({
  note,
  playing,
  progress,
  onTogglePlay,
  onClose,
  sending,
  onSend,
  onResend,
  canSendToTodoist,
}: {
  note: VoiceNote;
  playing: boolean;
  /** 0..1 through the recording. */
  progress: number;
  onTogglePlay: () => void;
  onClose: () => void;
  sending: boolean;
  onSend: () => void;
  onResend: () => void;
  /** A connected integration can take this note by hand, cutoff or not. */
  canSendToTodoist: boolean;
}) {
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const reduce = useReducedMotion();
  const sheetHeight = Math.min(390, Math.max(340, windowHeight * 0.48));
  const translateY = useSharedValue(sheetHeight + 60);
  const dragStartY = useSharedValue(0);
  const closing = useSharedValue(false);

  React.useEffect(() => {
    if (reduce) {
      translateY.value = 0;
      return;
    }
    translateY.value = withTiming(0, {
      duration: 220,
      easing: Easing.out(Easing.cubic),
    });
  }, [reduce, translateY]);

  const close = React.useCallback(() => {
    if (closing.value) return;
    closing.value = true;
    if (reduce) {
      onClose();
      return;
    }
    translateY.value = withTiming(
      sheetHeight + 60,
      { duration: 160, easing: Easing.out(Easing.cubic) },
      (finished) => {
        if (finished) runOnJS(onClose)();
      }
    );
  }, [closing, onClose, reduce, sheetHeight, translateY]);

  /* The grabber is a real handle, not trim. A short pull springs back; a long one
   * finishes the same exit the backdrop uses. The dismissal runs from the worklet
   * so the sheet never waits on the JS thread to start moving. */
  const drag = React.useMemo(
    () =>
      Gesture.Pan()
        .minDistance(1)
        .onBegin(() => {
          if (closing.value) return;
          cancelAnimation(translateY);
          dragStartY.value = translateY.value;
        })
        .onUpdate((event) => {
          if (closing.value) return;
          translateY.value = Math.max(0, dragStartY.value + event.translationY);
        })
        .onEnd((event) => {
          if (closing.value) return;
          const dismissed = event.translationY > 72 || event.velocityY > 900;
          if (!dismissed) {
            translateY.value = reduce
              ? 0
              : withSpring(0, { damping: 18, stiffness: 320, mass: 0.5 });
            return;
          }
          closing.value = true;
          if (reduce) {
            runOnJS(onClose)();
            return;
          }
          translateY.value = withTiming(
            sheetHeight + 60,
            { duration: 160, easing: Easing.out(Easing.cubic) },
            (finished) => {
              if (finished) runOnJS(onClose)();
            }
          );
        }),
    [closing, dragStartY, onClose, reduce, sheetHeight, translateY]
  );

  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }],
  }));

  const stamp = noteStamp(note.createdAtEpoch);
  const day = noteDayLabel(note.createdAtEpoch);
  const transcript = note.transcript.trim();
  const body =
    transcript || (note.status === 'transcribing' ? 'Transcribing…' : 'No speech detected');
  const duration = Math.max(0, note.durationMs / 1000);
  const delivery = note.todoist;
  const audio = delivery?.audio;
  const waiting = delivery?.status === 'sending' || sending;
  const offerSend =
    !delivery && canSendToTodoist && note.status === 'ready' && note.transcript.trim().length > 0;

  return (
    <Modal visible transparent statusBarTranslucent animationType="none" onRequestClose={close}>
      <GestureHandlerRootView style={{ flex: 1 }}>
        <View className="flex-1 justify-end">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close player"
            onPress={close}
            className="absolute inset-0"
            style={{ backgroundColor: 'rgba(0,0,0,0.34)' }}
          />
          <Animated.View
            style={[{ height: sheetHeight, paddingBottom: insets.bottom + 14 }, sheetStyle]}
            className="rounded-t-[18px] border-t border-border bg-card px-[18px] pt-2.5">
            <GestureDetector gesture={drag}>
              <View className="-mt-1 mb-1 h-5 items-center justify-center">
                <View className="h-[3px] w-9 rounded-full bg-border" />
              </View>
            </GestureDetector>

            <View>
              <Text className="font-sans text-xs text-dim">
                {day}, {stamp.time}
              </Text>
              <Text
                numberOfLines={3}
                ellipsizeMode="tail"
                className="mt-1 font-display text-[24px] leading-[28px] text-foreground">
                {body}
              </Text>
            </View>

            <View className="mt-2">
              <NoteSparkline
                peaks={note.peaks ?? []}
                progress={progress}
                duration={duration}
                playing={playing}
                height={96}
                onPress={onTogglePlay}
              />
            </View>

            {delivery ? (
              <View className="mt-2 flex-row items-center gap-2">
                <Icon
                  as={ListTodo}
                  size={13}
                  className={
                    delivery.status === 'sent'
                      ? 'text-success'
                      : delivery.status === 'failed'
                        ? 'text-destructive'
                        : 'text-dim'
                  }
                />
                {delivery.status === 'sent' ? (
                  <>
                    <Text
                      numberOfLines={1}
                      className="min-w-0 flex-1 font-sans text-xs text-muted-foreground">
                      Sent to Todoist
                      {delivery.sentAt ? `, ${noteStamp(delivery.sentAt / 1000).time}` : ''}
                      {audio
                        ? audio.status === 'attached'
                          ? ', audio attached'
                          : audio.status === 'failed'
                            ? ', audio failed'
                            : ', attaching audio…'
                        : ''}
                    </Text>
                    {delivery.taskId ? (
                      <Pressable
                        onPress={() =>
                          void Linking.openURL(
                            `https://app.todoist.com/app/task/${delivery.taskId}`
                          )
                        }
                        accessibilityRole="link"
                        accessibilityLabel="Open task in Todoist"
                        className="h-7 w-7 items-center justify-center rounded-md">
                        <Icon as={ExternalLink} size={13} className="text-dim" />
                      </Pressable>
                    ) : null}
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={sending}
                      onPress={onResend}
                      accessibilityHint="Creates another task in Todoist"
                      className="h-7 px-2">
                      <Text className="font-sans-md text-xs text-dim">Resend</Text>
                    </Button>
                    {audio?.status === 'failed' ? (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={sending}
                        onPress={onSend}
                        className="h-7 px-2">
                        <Text className="font-sans-md text-xs">
                          {sending ? 'Retrying…' : 'Retry audio'}
                        </Text>
                      </Button>
                    ) : null}
                  </>
                ) : (
                  <>
                    <Text
                      numberOfLines={1}
                      className="min-w-0 flex-1 font-sans text-xs text-muted-foreground">
                      {delivery.status === 'failed'
                        ? (delivery.error ?? 'Not sent to Todoist')
                        : waiting
                          ? 'Sending to Todoist…'
                          : 'Not sent to Todoist'}
                    </Text>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={waiting}
                      onPress={onSend}
                      className="h-7 px-2">
                      <Text className="font-sans-md text-xs">
                        {waiting ? 'Sending…' : 'Send now'}
                      </Text>
                    </Button>
                  </>
                )}
              </View>
            ) : offerSend ? (
              <View className="mt-2 flex-row items-center gap-2">
                <Icon as={ListTodo} size={13} className="text-dim" />
                <Text className="min-w-0 flex-1 font-sans text-xs text-muted-foreground">
                  Send this note to Todoist
                </Text>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={sending}
                  onPress={onSend}
                  className="h-7 px-2">
                  <Text className="font-sans-md text-xs">{sending ? 'Sending…' : 'Send'}</Text>
                </Button>
              </View>
            ) : null}
          </Animated.View>
        </View>
      </GestureHandlerRootView>
    </Modal>
  );
}
