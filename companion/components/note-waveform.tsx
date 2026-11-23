import { Icon } from '~/components/ui/icon';
import { Pause, Play } from 'lucide-react-native';
import * as React from 'react';
import { Pressable, View } from 'react-native';

import { WAVE_BARS } from '~/src/notes/waveform';

/* A note's waveform: play/pause at the left, one bar per stored peak, and the accent
 * line where playback has reached. Drawn rather than composed from registry parts,
 * for the same reason panel-glyph is: it is a picture of the audio, not a control
 * with a label. Without `onPress` it is drawn, not tappable - the note row around it
 * is the hit target and the only thing a screen reader announces. */
export function NoteWaveform({
  peaks,
  playing,
  progress,
  height = 32,
  onPress,
}: {
  peaks: number[];
  playing: boolean;
  /** 0..1 through the recording; held where playback stopped, 0 when idle. */
  progress: number;
  /** Strip height in px; bars and the playhead are sized from it. */
  height?: number;
  onPress?: () => void;
}) {
  const bars = peaks.length > 0 ? peaks : new Array(WAVE_BARS).fill(0);
  const played = Math.min(1, Math.max(0, progress));

  const strip = (
    <View className="flex-row items-center gap-2.5">
      <Icon as={playing ? Pause : Play} size={13} className="text-muted-foreground" />
      <View className="flex-1 flex-row items-center gap-0.5" style={{ height }}>
        {bars.map((peak, i) => (
          <View
            key={i}
            className="flex-1 rounded-none bg-muted-foreground"
            // 2px is the floor, so a silent note is a thin even line, not a gap.
            style={{ height: 2 + Math.min(1, Math.max(0, peak)) * (height - 2) }}
          />
        ))}
        {played > 0 ? (
          <View
            className="absolute top-0 w-0.5 bg-pop"
            style={{ height, left: `${played * 100}%` }}
          />
        ) : null}
      </View>
    </View>
  );

  if (!onPress) {
    return (
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {strip}
      </View>
    );
  }

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={playing ? 'Pause recording' : 'Play recording'}
      className="py-1">
      {strip}
    </Pressable>
  );
}
