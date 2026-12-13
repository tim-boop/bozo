/* Todoist's connection. The config is a settings-shaped document; the token is a
 * credential and lives in the Keystore-backed store, like accounts.ts.
 *
 * This is the only file that may name expo-secure-store. It must stay usable from
 * the headless link, which has no React tree and no screen to reconnect with. */

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';

export interface TodoistConfig {
  /** Send new notes automatically. Manual sends work either way. */
  enabled: boolean;
  /** Null means no destination has been chosen yet. */
  projectId: string | null;
  projectName: string | null;
  sectionId: string | null;
  sectionName: string | null;
  /** Unix seconds. Notes older than this are never sent automatically. */
  sinceEpoch: number;
  /** Upload the recording as a comment on the task. Off by default: audio
   *  leaving the phone is a deliberate choice. */
  attachAudio: boolean;
  /** Label names applied to every new task. */
  labels: string[];
  /** Todoist API priority: 1 normal, 4 urgent. Null uses Todoist's default. */
  priority: number | null;
  /** Let Todoist parse dates, projects and labels from the note's first line. */
  smartAdd: boolean;
  /** The Inbox has no project token in Quick Add. */
  projectInbox: boolean;
}

const CONFIG_KEY = 'bozo.integrations.todoist.v1';
const TOKEN_KEY = 'todoist_token';

export async function loadTodoistConfig(): Promise<TodoistConfig | null> {
  try {
    const raw = await AsyncStorage.getItem(CONFIG_KEY);
    if (!raw) return null;
    return normalise(JSON.parse(raw) as Partial<TodoistConfig>);
  } catch {
    // A corrupt document must not become a connection that silently sends.
    return null;
  }
}

export async function saveTodoistConfig(config: TodoistConfig): Promise<void> {
  try {
    await AsyncStorage.setItem(CONFIG_KEY, JSON.stringify(config));
  } catch {
    // Losing a setting must never break the note pipeline.
  }
}

export async function loadTodoistToken(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(TOKEN_KEY);
  } catch {
    return null;
  }
}

export async function saveTodoistToken(token: string): Promise<void> {
  await SecureStore.setItemAsync(TOKEN_KEY, token);
}

export async function disconnectTodoist(): Promise<void> {
  await Promise.allSettled([
    SecureStore.deleteItemAsync(TOKEN_KEY),
    AsyncStorage.removeItem(CONFIG_KEY),
  ]);
}

function normalise(raw: Partial<TodoistConfig>): TodoistConfig {
  return {
    enabled: raw.enabled !== false,
    projectId: typeof raw.projectId === 'string' ? raw.projectId : null,
    projectName: typeof raw.projectName === 'string' ? raw.projectName : null,
    sectionId: typeof raw.sectionId === 'string' ? raw.sectionId : null,
    sectionName: typeof raw.sectionName === 'string' ? raw.sectionName : null,
    /* A missing cutoff must fail closed. Sending the whole archive because an
     * old document lacked a field is the one mistake this setting exists to
     * prevent. */
    sinceEpoch:
      typeof raw.sinceEpoch === 'number' && Number.isFinite(raw.sinceEpoch)
        ? raw.sinceEpoch
        : Math.floor(Date.now() / 1000),
    attachAudio: raw.attachAudio === true,
    labels: normaliseLabels(raw.labels),
    priority:
      typeof raw.priority === 'number' && raw.priority >= 1 && raw.priority <= 4
        ? raw.priority
        : null,
    smartAdd: raw.smartAdd !== false,
    projectInbox:
      raw.projectInbox === true || (raw.projectInbox === undefined && raw.projectName === 'Inbox'),
  };
}

function normaliseLabels(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return Array.from(
    new Set(
      raw
        .filter((label): label is string => typeof label === 'string')
        .map((label) => label.trim())
        .filter(Boolean)
    )
  ).slice(0, 20);
}
