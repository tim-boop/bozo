/* The one namespace a slot's calendar ids live in.
 *
 * A slot names Google calendars signed in through the browser (see
 * google-signin.ts), so an id has to carry the account it belongs to: two accounts
 * can legitimately expose the same calendar id - a shared calendar is the same id
 * from both sides - and they need different tokens to read it. Prefixing keeps the
 * settings document self-describing and lets an id written by an older build that
 * stored bare phone calendar ids be recognized as stale and dropped. */

export const GOOGLE_PREFIX = 'google:';

/** The id a slot stores for one calendar of one signed-in Google account. */
export function googleCalendarId(accountId: string, calendarId: string): string {
  return `${GOOGLE_PREFIX}${accountId}:${calendarId}`;
}

export interface ParsedId {
  accountId: string;
  calendarId: string;
}

/* Split on the first two colons only. Google calendar ids are addresses
 * ("…@group.v.calendar.google.com") and a future one containing a colon must not
 * be truncated into a different calendar that happens to exist. */
export function parseCalendarId(id: string): ParsedId | null {
  if (!id.startsWith(GOOGLE_PREFIX)) return null;
  const rest = id.slice(GOOGLE_PREFIX.length);
  const cut = rest.indexOf(':');
  if (cut <= 0) return null;
  return { accountId: rest.slice(0, cut), calendarId: rest.slice(cut + 1) };
}

/** True only for an id a slot can still read. Used to drop stale ids on load. */
export function isGoogleCalendarId(id: string): boolean {
  return parseCalendarId(id) !== null;
}
