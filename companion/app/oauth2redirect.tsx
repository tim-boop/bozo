import { Redirect } from 'expo-router';

/* Where the browser comes back to.
 *
 * Not a screen anyone should ever see. The OAuth redirect is
 * `io.github.timboop.bozo:/oauth2redirect` (src/calendar/google-config.ts), and
 * Android delivers that as an intent to MainActivity - which means TWO things react
 * to it: expo-web-browser resolves the auth session with the code, and expo-router
 * treats `/oauth2redirect` as a path to navigate to. The first is what we want; the
 * second used to land on the router's "Unmatched Route" screen, so a sign-in that
 * had entirely succeeded looked like a crash.
 *
 * A route that exists and immediately bounces to the screen the user started from
 * is the fix. Registered with `href: null` in _layout.tsx so it is never a tab. */
export default function OAuthRedirect() {
  return <Redirect href="/settings/accounts" />;
}
