# Signing a Microsoft account into the app

Microsoft calendars (Outlook.com and Microsoft 365 work or school) are the second
signed-in provider alongside Google. The app reads them straight from Microsoft
Graph, read-only, and signs in with your own Microsoft Entra app registration.

|                         | Signed in here                                          |
| ----------------------- | ------------------------------------------------------- |
| Where the account lives | this app only                                           |
| What reads it           | `src/calendar/microsoft-reader.ts` → Microsoft Graph    |
| Works offline           | last fetched days only (`day-cache.ts`)                 |
| Right for               | Outlook.com and Microsoft 365 (work or school) accounts |

A calendar reaches the app by signing the account into the app alone, in a browser
tab, read-only and never added to the phone. Both providers can be signed in at
once, and one slot can merge Google and Microsoft calendars. Slot ids are
namespaced (`google:<account>:<calendar>` and `microsoft:<account>:<calendar>`, see
`src/calendar/ids.ts`); an id with no known namespace is dropped on load.

## What you need

You need two things, and they can use the same Microsoft account:

1. **A Microsoft calendar account.** Any Outlook.com, Hotmail, Live or work/school
   Microsoft 365 account works. A personal account is enough to test the whole
   flow; if you don't have one, create a free account at
   [signup.live.com](https://signup.live.com/).
2. **A Microsoft Entra directory (tenant) to hold the app registration.** A
   personal Microsoft account doesn't have one by default. Creating a free Azure
   account with your personal account creates a **Default Directory** tenant; no
   paid resources or subscriptions are needed for an app registration. See
   [Step 1](#step-1-get-a-directory-for-the-app-registration) below if you don't
   already have a tenant.

You do **not** need a work account, an admin, a client secret, or a paid Microsoft
365 subscription. The app ships no credentials — each person creates their own app
registration and pastes its ID into the app. It uses the `common` authority and
authorization code + PKCE (no secret).

## Step 1: get a directory for the app registration

If you already have a Microsoft Entra tenant (from another Azure account, a work
account, or a Microsoft 365 Developer Program sandbox), skip to
[Step 2](#step-2-register-the-application) and use that tenant.

A personal Microsoft account on its own is not a tenant. If you open the Entra
admin center with it and don't have a directory, Microsoft shows:

> Pick an account
>
> Selected user account does not exist in tenant 'Microsoft Services' and cannot
> access the application '74658136-14ec-4630-ad9b-26e160ff0fc6' in that tenant. The
> account needs to be added as an external user in the tenant first. Please use a
> different account.

That is not an app bug and not a problem with your Microsoft account — the account
simply has no directory yet. Create one for free:

1. Open an **InPrivate/incognito** browser window so the old Microsoft Services
   session isn't reused.
2. Go to [azure.microsoft.com/free](https://azure.microsoft.com/free/) and choose
   **Start free** / **Try Azure for free**.
3. Sign in with your personal Microsoft account.
4. Complete the sign-up. Microsoft may ask for a phone number and a card to verify
   identity; you do not need to create or pay for any resources. App registrations
   themselves are free.
5. When sign-up finishes, your account has a tenant called **Default Directory**
   and you are its global administrator.
6. Open [entra.microsoft.com](https://entra.microsoft.com/). In the top-right
   account/directory menu, switch from **Microsoft Services** to **Default
   Directory**.
7. You should now be able to open **Entra ID → App registrations**. If the browser
   still shows the Microsoft Services error, sign out completely or retry in a
   fresh InPrivate window and pick **Default Directory** explicitly.

## Step 2: register the application

1. In the Microsoft Entra admin center (`entra.microsoft.com`), go to **Entra ID →
   App registrations** and choose **New registration**. The page heading is
   **Register an application**.
2. **Name:** enter something like `Bozo`.
3. **Supported account types:** open the dropdown and choose:

   **Any Entra ID Tenant + Personal Microsoft accounts**

   Do **not** choose **Multiple Entra ID tenants**, which excludes personal
   Outlook.com accounts. This option is what lets the app use the `common`
   endpoint for both personal and work/school accounts.
4. **Redirect URI:** change the platform dropdown from **Web** to **Public
   client/native (mobile & desktop)** (the dropdown may truncate this label to
   `Public client/native (mobile …`). Then enter exactly:

   ```text
   io.github.timboop.bozo://oauth2redirect
   ```

5. Leave **Service management reference (optional)** blank.
6. Scroll down below the fold and click **Register**.

## Step 3: configure Authentication (Preview)

Open **Authentication (Preview)** in the left menu. The page has three tabs:

- **Redirect URI configuration** — confirm
  `io.github.timboop.bozo://oauth2redirect` is listed under the
  **Public client/native (mobile & desktop)** / **Mobile and desktop
  applications** platform. If it is missing, add it there with **Add a platform**
  → **Mobile and desktop applications** → custom redirect URI.
- **Supported accounts** — confirm the dropdown reads **Any Entra ID Tenant +
  Personal Microsoft accounts**.
- **Settings** — find **Allow public client flows** and set it to **Enabled**.
  This is required because the app is a public client with no secret. Leave the
  other toggles (such as **Enable Live SDK support** and **App instance property
  lock**) at their defaults; this app doesn't use them.

Do **not** create a client secret. **Certificates & secrets** should be left
alone: the app uses authorization code + PKCE, and a secret shipped in an APK
would not be secret anyway.

## Step 4: copy the Application (client) ID

On **Overview**, copy the **Application (client) ID** — a GUID such as
`11111111-2222-3333-4444-555555555555`.

## Step 5: add the API permissions

1. Open **API permissions** in the left menu. You will normally see
   **Microsoft Graph (1)**:
   - `User.Read` — Type **Delegated** — Description **Sign in and read user
     profile** — Admin consent required **No**
2. Click **+ Add a permission** → **Microsoft Graph** → **Delegated permissions**.
3. Search for `Calendars.Read`, tick **Calendars.Read** (not
   `Calendars.ReadWrite`), and click **Add permissions**.
4. Confirm the list now shows **Microsoft Graph (2)**:
   - `Calendars.Read` — Delegated — **Read user calendars** — Admin consent
     required **No**
   - `User.Read` — Delegated — **Sign in and read user profile** — Admin consent
     required **No**

## Step 6: sign in in the companion app

The app's setup page is under **Settings → Calendars → Providers → Microsoft**.
The Microsoft row looks like the Todoist integration row and shows `Connected`,
`Not set up`, `Not connected` or `Sign-in needed`.

1. In the app, open **Settings → Calendars**.
2. Under **Providers**, tap **Microsoft**. The page title is **Microsoft** and its
   setup card is **Microsoft sign-in**.
3. Paste the **Application (client) ID** into the **Account ID** field. The note
   says: “Sign-in uses your own Microsoft Entra app registration, not the app
   author’s.” The **Read the Microsoft setup guide** link opens this document.
4. Tap **Save**, then **Sign in with Microsoft**.
5. A browser Custom Tab opens Microsoft's sign-in and consent page. Sign in with
   the Outlook.com or work/school account whose calendar you want, and approve the
   read-only requests. The app asks for `openid`, `profile`, `email`,
   `offline_access`, `User.Read` and `Calendars.Read`.
6. Put some events in the account at [outlook.live.com/calendar](https://outlook.live.com/calendar):
   a timed event, an all-day event, a multi-day all-day event and a recurring
   event with one cancelled occurrence are useful checks.
7. Open **Slots** and tick the Microsoft calendars (and Google calendars, if signed
   in) into the slot you want. Rows are labelled `Google · account` or
   `Microsoft · account`, and one slot can mix both providers.

To change the Application (client) ID later, go back to **Settings → Calendars →
Providers → Microsoft**, edit **Account ID**, tap **Save**, and sign in again if
needed.

## What can block work or school accounts

- **Tenant restrictions.** Some organisations restrict which apps or tenants can
  read calendars, block external OAuth apps entirely, or require an app to be
  assigned to the user (`AADSTS50105`). If your admin agrees to approve it, have
  them register the app in the company tenant as well (using the same settings,
  including multitenant + personal accounts, since the app uses `common`) and give
  you that tenant-owned Application (client) ID to paste into **Account ID**.

## Testing checklist

- Timed events land at the right local time; timed midnight events are separate
  from all-day events.
- All-day and multi-day all-day events land on the correct days (the end date is
  exclusive).
- Recurring events expand correctly; a cancelled occurrence is skipped; an event
  with an empty subject shows `(no title)`.
- A slot containing both Google and Microsoft calendars merges both, labelled by
  provider and account.
- After a successful sync, put the phone in airplane mode and refresh: last-known
  days survive rather than going blank.
- Force-close and reopen the app; the first refresh silently rotates and persists
  the refresh token.
- Revoke the app's access at
  [account.microsoft.com/privacy/app-access](https://account.microsoft.com/privacy/app-access)
  and refresh: the row shows **Sign-in needed**, cached days remain visible, and
  **Sign in again** recovers it.
- Sign out removes the refresh token, cached days and slot selections; it does not
  delete the Microsoft account.

## Refresh tokens and sign-in needed

Refresh tokens expire after prolonged inactivity (commonly about 90 days,
depending on tenant policy) or can be invalidated by a password change,
revocation or Conditional Access policy. When that happens, the account row shows
**Sign-in needed** and the board keeps using its cached days until you sign in
again.

A failed read is never treated as an empty day: `day-cache.ts` keeps last known
events per provider/account/calendar/day, so a dropped request falls back to the
previous answer while an unknown day stays unknown.

## What sign-out does

Deletes the refresh token from the Keystore, drops the account's cached days and
prunes its calendars from every slot. It does **not** revoke the grant on
Microsoft's side — revoke the app's access at
[account.microsoft.com/privacy/app-access](https://account.microsoft.com/privacy/app-access)
(personal) or ask your organisation's admin (work/school) if you want that too.
The sign-out dialog says the same.

## Where the code is

```text
src/calendar/microsoft-signin.ts  the browser leg: PKCE, Custom Tab, code exchange
src/calendar/microsoft-config.ts  redirect uri + Application (client) ID GUID check
src/store/microsoft-client.ts     the Application (client) ID the user entered
src/calendar/microsoft-api.ts     the only file naming Entra and Graph endpoints
src/calendar/microsoft-tokens.ts  silent refresh — must work with no UI at 3am
src/calendar/microsoft-reader.ts  a CalendarReader over one Microsoft account
src/calendar/provider-reader.ts   shared cached reader and event normalisation
src/calendar/day-cache.ts         last-known days, so a failed read is not empty
src/calendar/make-reader.ts       the composite every sync path builds
src/store/accounts.ts             provider-scoped account rows (AsyncStorage) + tokens
app/oauth2redirect.tsx            the landing route, so the redirect is not a 404
app/settings/accounts/            Calendars list + Google/Microsoft setup pages
components/calendar-provider-setup.tsx  the provider setup page UI
```

The split between `microsoft-signin.ts` and `microsoft-tokens.ts` mirrors Google:
sign-in needs a foreground app, a browser and a person; refresh needs none of the
three, because the standing link answers the board from a headless task hours after
anyone last held the phone.
