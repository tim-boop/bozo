/* Fixed Microsoft configuration and Application (client) ID shape check. */

/* Entra public clients require the double-slash custom-scheme form. */
export const MICROSOFT_REDIRECT_URI = 'io.github.timboop.bozo://oauth2redirect';

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Entra Application (client) IDs are GUIDs; loose shape check only. */
export function isMicrosoftClientId(value: string): boolean {
  return GUID.test(value.trim());
}
