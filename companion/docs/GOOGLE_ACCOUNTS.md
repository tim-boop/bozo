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

A slot can merge several signed-in Google and Microsoft accounts. Ids are
namespaced (`google:<account>:<calendar>` and `microsoft:<account>:<calendar>`, see
`src/calendar/ids.ts`); an id with no known namespace is dropped on load.

## Console setup (once)

1. Go to the [Google Cloud Console](https://console.cloud.google.com/) and create a
   project (project dropdown at the top → **New Project** → give it a name like
   `bozo` → **Create**).
2. Enable the Calendar API: **APIs & Services → Library** → search for **Google
   Calendar API** → **Enable**.
3. Configure the OAuth consent screen: **APIs & Services → OAuth consent screen**
   (this opens **Google Auth platform**) → **Get started**. Set **App name** to
   `bozo`, pick your **User support email**, choose **External** for the audience,
   enter a **Contact Information** email, and click **Create**.
   - Open **Branding**. For a personal-use app Google requires these fields even
     though they aren't marked with an asterisk: **Application home page** (your
     own domain or a placeholder such as `https://example.com`), **Application
     privacy policy link** (same), and **Authorized domains** (add the matching
     domain, e.g. `example.com`). Leave **App logo** and **Application terms of
     service link** blank and click **Save**.
   - Open **Data Access** → **Add or remove scopes**, paste
     `https://www.googleapis.com/auth/calendar.readonly`, tick it, click
     **Update**, then **Save**.
   - Open **Audience** and click **Publish app** → **Push to production** so the
     publishing status reads **In production**. If it stays in **Testing**, Google
     expires your sign-in token after 7 days and the display quietly stops
     updating (the app shows **Sign-in needed** on the account row).
4. Create the Android OAuth client: **APIs & Services → Credentials** → **+ Create
   credentials** → **OAuth client ID**, **Application type = Android**.
   - Package name: `io.github.timboop.bozo`
   - SHA-1: generate your own (Google requires every Cloud project to have a
     unique SHA-1):
     ```bash
     openssl rand -hex 20 | tr 'a-f' 'A-F' | sed 's/../&:/g; s/:$//'
     ```
     It outputs 20 colon-separated hex pairs looking something like
     `A1:B2:C3:...:F0`. Paste that into the SHA-1 field.
   - Expand **Advanced settings** and tick **Enable Custom URI Scheme** *(required
     so the browser sign-in can redirect back to the app)*. Without it Google
     refuses the request before any account chooser appears — `Error 400:
     invalid_request`, detail "Custom URI scheme is not enabled for your Android
     client". Google uses the single-slash redirect
     `io.github.timboop.bozo:/oauth2redirect` (Microsoft uses two slashes).
   - Click **Create** and copy the generated **Client ID** (it ends in
     `.apps.googleusercontent.com`).
5. Paste the Client ID into the app: **Settings → Calendars → Providers → Google →
   Client ID**, tap **Save**, then **Sign in with Google**. It is stored on the
   device, not built in, so this project ships no one's Cloud project and each
   person brings their own. There is no client secret — an Android client has none,
   and PKCE is what proves the exchange.
6. For source builds, `npm run release` is required after native changes (new
   modules such as `expo-web-browser` or `expo-secure-store`, or a redirect scheme).
   The script refuses to build if a client id has somehow been baked in; there is no
   env var for one any more.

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
and nothing anywhere says why, unless you open the Calendars screen and see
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
