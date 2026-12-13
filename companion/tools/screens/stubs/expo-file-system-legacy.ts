/* Screenshot-only expo-file-system/legacy: only the model download path reads
 * this module, and downloads never run in screenshot mode. */

export const documentDirectory = 'file:///documents/';

export async function makeDirectoryAsync(_path: string, _options?: unknown): Promise<void> {}

export function createDownloadResumable(
  _url: string,
  _fileUri: string,
  _options?: unknown,
  _callback?: unknown
) {
  return {
    async downloadAsync(): Promise<null> {
      return null;
    },
  };
}

export async function getInfoAsync(_uri: string): Promise<{ exists: boolean }> {
  return { exists: false };
}

export async function readAsStringAsync(_uri: string): Promise<string> {
  return '';
}

export async function deleteAsync(_uri: string): Promise<void> {}
