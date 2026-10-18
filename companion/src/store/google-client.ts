/* The Google OAuth client id for in-app sign-in, entered by the user.
 *
 * Deliberately NOT a build-time constant. A baked id would be the app author's
 * Cloud project, so every install would spend that project's quota and sit under
 * its permanent 100-user cap. Stored here, the id belongs to whoever typed it, and
 * a build with nothing stored simply cannot sign in - which is the whole point.
 *
 * AsyncStorage, not the Keystore: a client id is not a secret (it ships in every
 * APK that has one), and the headless link task reads it to refresh tokens with no
 * UI, the same way it reads its refresh tokens from accounts.ts. */

import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'eink-calendar/google-client/v1';

export async function loadGoogleClientId(): Promise<string> {
  try {
    return (await AsyncStorage.getItem(KEY)) ?? '';
  } catch {
    // A store that will not open reads as "no id" - sign-in unavailable, never a
    // fallback to anyone else's project.
    return '';
  }
}

export async function saveGoogleClientId(id: string): Promise<void> {
  try {
    await AsyncStorage.setItem(KEY, id);
  } catch {
    /* Losing it costs a re-entry, never a sync. */
  }
}
