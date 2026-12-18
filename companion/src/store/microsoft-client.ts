/* The user's own Microsoft Entra Application (client) ID, stored on-device. */

import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'eink-calendar/microsoft-client/v1';

export async function loadMicrosoftClientId(): Promise<string> {
  try {
    return (await AsyncStorage.getItem(KEY)) ?? '';
  } catch {
    return '';
  }
}

export async function saveMicrosoftClientId(id: string): Promise<void> {
  try {
    await AsyncStorage.setItem(KEY, id);
  } catch {
    /* Losing it costs a re-entry, never a sync. */
  }
}
