/* Screenshot-only expo-audio: a player that reports silence, so the notes list
 * renders without a browser audio device or a real WAV file. */

import * as React from 'react';

const player = {
  pause(): void {},
  play(): void {},
  replace(_source?: unknown): void {},
  async seekTo(_seconds: number): Promise<void> {},
};

const status = {
  playing: false,
  currentTime: 0,
  didJustFinish: false,
};

export function useAudioPlayer(): typeof player {
  return React.useMemo(() => player, []);
}

export function useAudioPlayerStatus(): typeof status {
  return status;
}

export async function setAudioModeAsync(_mode?: unknown): Promise<void> {}
