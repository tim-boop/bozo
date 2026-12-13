/* Screenshot-only whisper.rn: the real engine is a native module and the
 * harness never transcribes. The import is dynamic, so this only matters if a
 * screen is poked while a capture is being set up. */

export async function initWhisper(): Promise<never> {
  throw new Error('Whisper is unavailable in screenshot mode');
}
