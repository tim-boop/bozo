/* Namespaced slot calendar ids: `<provider>:<accountId>:<calendarId>`.
 * Bare ids from older builds are not readable and are dropped on load. */

import type { Provider } from './providers.ts';

export const GOOGLE_PREFIX = 'google:';
export const MICROSOFT_PREFIX = 'microsoft:';

export function googleCalendarId(accountId: string, calendarId: string): string {
  return `${GOOGLE_PREFIX}${accountId}:${calendarId}`;
}

export function microsoftCalendarId(accountId: string, calendarId: string): string {
  return `${MICROSOFT_PREFIX}${accountId}:${calendarId}`;
}

export function calendarIdFor(provider: Provider, accountId: string, calendarId: string): string {
  return provider === 'microsoft'
    ? microsoftCalendarId(accountId, calendarId)
    : googleCalendarId(accountId, calendarId);
}

export function calendarIdsForAccount(account: {
  provider: Provider;
  id: string;
  calendars: { id: string }[];
}): string[] {
  return account.calendars.map((c) => calendarIdFor(account.provider, account.id, c.id));
}

export interface ParsedId {
  provider: Provider;
  accountId: string;
  calendarId: string;
}

/* Split on the first two colons only: calendar ids may contain colons. */
export function parseCalendarId(id: string): ParsedId | null {
  let provider: Provider;
  let prefix: string;
  if (id.startsWith(GOOGLE_PREFIX)) {
    provider = 'google';
    prefix = GOOGLE_PREFIX;
  } else if (id.startsWith(MICROSOFT_PREFIX)) {
    provider = 'microsoft';
    prefix = MICROSOFT_PREFIX;
  } else {
    return null;
  }
  const rest = id.slice(prefix.length);
  const cut = rest.indexOf(':');
  if (cut <= 0) return null;
  return { provider, accountId: rest.slice(0, cut), calendarId: rest.slice(cut + 1) };
}

export function isGoogleCalendarId(id: string): boolean {
  return parseCalendarId(id)?.provider === 'google';
}

export function isMicrosoftCalendarId(id: string): boolean {
  return parseCalendarId(id)?.provider === 'microsoft';
}

export function isCalendarId(id: string): boolean {
  return parseCalendarId(id) !== null;
}
