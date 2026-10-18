/* The fixed piece of Google configuration, and how to recognise a client id.
 *
 * The client id itself is NOT here and cannot be: it is entered by the user on the
 * Set up calendars screen and kept by src/store/google-client.ts, so a build ships
 * no one's Cloud project. A baked id would mean every install spent the app
 * author's quota and sat under their project's permanent 100-user cap. See
 * docs/GOOGLE_ACCOUNTS.md. */

/* The redirect Google requires for an Android client: the package name, reversed
 * DNS, as a scheme. Declared in app.json's `scheme` array so Android actually
 * routes it back to us. */
export const GOOGLE_REDIRECT_URI = 'io.github.timboop.bozo:/oauth2redirect';

/* A loose shape check, for the setup field's own sake. The only thing we can be
 * sure of is Google's domain suffix, and rejecting a valid id would be worse than
 * letting the browser say no. */
export function isGoogleClientId(value: string): boolean {
  return value.trim().endsWith('.apps.googleusercontent.com');
}
