# Signing a Google account into the app

There is one way a calendar reaches this app: an account signed in here, read
straight from the Calendar REST API.

| | Signed in here |
|---|---|
| Where the account lives | this app only |
| What reads it | `src/calendar/google-reader.ts` → Calendar API |
| Works offline | last fetched days only (`google-cache.ts`) |
| Right for | any account, and the only option for a **work** account |

Signing in here exists because putting a work account on a personal phone signs it
into Gmail, Drive, Photos and everything else the OS syncs, which is a large thing
to do in order to put six meetings on an e-ink panel. In-app sign-in grants **one
read-only calendar scope to one app**, in a browser tab, and the account appears
nowhere else on the device. The phone's own OS-synced calendars are not read.

A slot can merge several signed-in accounts. Ids are namespaced
(`google:<account>:<calendar>`, see `src/calendar/ids.ts`); an id left over from the
days the phone's own calendars were read has no namespace and is dropped on load.

## Console setup (once)

1. In the Google Cloud console, enable the **Google Calendar API** on the project.
2. Create an OAuth client, type **Android**:
   - package name `io.github.timboop.bozo`
   - SHA-1 `5E:8F:16:06:2E:A3:CD:2C:4A:0D:54:78:76:BA:A6:F3:8C:AB:F6:25` — the
     React Native template's checked-in debug keystore, which signs **both** the
     debug and the release build here (see `tools/release.sh`). It lives at
     `android/app/debug.keystore` (written by `expo prebuild`), **not** at
     `~/.android/debug.keystore`, which this project never uses:
     ```bash
     keytool -list -v -keystore android/app/debug.keystore -storepass android
     ```
     Registering the wrong fingerprint fails at the browser, as `invalid_request`
     or a developer error — not at build time.
3. On that client, open **Advanced settings** and tick **Enable Custom URI Scheme**.
   New Android clients ship with it off, and without it Google refuses the request
   before any account chooser appears — `Error 400: invalid_request`, detail
   "Custom URI scheme is not enabled for your Android client". Our redirect is a
   custom scheme, so this is not optional.
4. Paste the client id into the app: **Set up calendars → Add a Google account →
   Google client id**, then Save. It is stored on the device, not built in, so this
   project ships no one's Cloud project and each person brings their own. There is no
   client secret — an Android client has none, and PKCE is what proves the exchange.
5. On the OAuth consent screen, add the scope
   `https://www.googleapis.com/auth/calendar.readonly`.
6. `npm run release` — a new native module (`expo-web-browser`,
   `expo-secure-store`) and a redirect scheme mean a rebuild, not a reload. The script
   refuses to build if a client id has somehow been baked in; there is no env var for
   one any more.

## Where the browser comes back to

`app/oauth2redirect.tsx` exists solely to catch the redirect. Android delivers
`io.github.timboop.bozo:/oauth2redirect` as an intent to MainActivity, so **two**
things react to it: expo-web-browser resolves the auth session with the code, and
expo-router tries to navigate to `/oauth2redirect`. With no such route, the router
lands on its "Unmatched Route" screen — and a sign-in that had entirely succeeded
reads as a crash. The route is registered with `href: null` in `app/_layout.tsx` so
it never becomes a tab.

## The consent screen tells the truth, eventually

Two things that look like bugs and are not:

- **Only "email address" listed.** Google shows *incremental* consent. An account
  that already granted calendar access to this Cloud project — which every account
  used with the firmware's own client has — sees only what is new, under a heading
  saying the app "already has some access". A never-consented account lists the
  calendar scope in full.
- **The Continue button is below the fold** on the unverified-app consent page, under
   *Advanced → Go to Bozo*. It reads as a dead end if you do not scroll.

## The three traps

**1. "Testing" expires refresh tokens after seven days.** While the consent screen
is in Testing, Google kills every refresh token weekly. On this device that reads as
"the display just stopped updating" — the board keeps showing its last synced days
and nothing anywhere says why, unless you open the Set up calendars screen and see
the account badged. Move the consent screen to **In production** before trusting it.
Unverified is fine at this scale (a warning screen on first sign-in, a 100-user cap);
verification is only about publishing to strangers.

**2. A Workspace admin can block the whole thing.** Many organisations restrict
unverified third-party apps from the Calendar API, and some block OAuth to external
apps entirely. If yours does, the browser leg fails and no app-side change fixes it.
Test the sign-in against the work account **before** anything else — it is a
ten-minute answer to a question that invalidates the feature.

**3. A failed read is not an empty day.** It must never become one: the board stores
each day's signature and would take a wrongly-empty day for the current truth, then
agree with the phone that nothing has changed. `google-cache.ts` keeps the last known
events per (calendar, day), so a fetch that fails falls back to them and a day that
has never been fetched stays absent rather than arriving blank.

## What sign-out does

Deletes the refresh token from the Keystore, drops the account's cached days, and
prunes its calendars from every slot. It does **not** revoke the grant at Google's
end — that is at myaccount.google.com, and claiming otherwise would be a lie the UI
could not back up.

## Where the code is

```
src/calendar/google-signin.ts    the browser leg: PKCE, Custom Tab, code exchange
src/calendar/google-config.ts    redirect uri + the client-id check
src/store/google-client.ts       the client id the user entered
src/calendar/google-api.ts       the only file naming the Calendar REST API
src/calendar/google-tokens.ts    silent refresh — must work with no UI at 3am
src/calendar/google-reader.ts    a CalendarReader over one account
src/calendar/google-cache.ts     last-known days, so a failed read is not an empty one
src/calendar/make-reader.ts      the composite every sync path builds
src/store/accounts.ts            account rows (AsyncStorage) + tokens (Keystore)
app/oauth2redirect.tsx           the landing route, so the redirect is not a 404
```

The split between `src/calendar/google-signin.ts` and `src/calendar/google-tokens.ts` is the
one piece of structure worth keeping: sign-in needs a foreground app, a browser and a
person; refresh needs none of the three, because the standing link answers the board
from a headless task hours after anyone last held the phone.
