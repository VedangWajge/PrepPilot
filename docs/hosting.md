# Hosting PrepPilot on Render (free)

This puts the job tracker on the internet behind a password, so you can use it from any device. It
uses **Render** (the web service) and **Neon** (the Postgres database), both on their free plans.
Running it on your laptop still works; none of this changes that.

**Read this first**
- Your applications, contacts, notes and salary are stored on Neon's servers, and the site is
  reachable by anyone who finds the address (they still need your password). The threats and
  controls are in [spec.md §12.2](../spec.md) (T10 to T17).
- The free web service **sleeps after about 15 minutes idle**. The first load after that takes up
  to a minute. The 10-minute sheet sync runs only while the service is awake; opening the app
  syncs it.
- Free plans change. Check Render's and Neon's current free-tier limits before you rely on them.
- Nothing here is deployed by the repository. You create the service yourself, and you deploy
  changes by hand.

## 1. Make the secrets

From `job-tracker\backend`, with the app stopped:

```
..\..\.venv\Scripts\python.exe -m app.hosted_setup
```

It asks for a password (at least 12 characters; a long passphrase is best) and prints three lines:
`PREPPILOT_PASSWORD_HASH`, `PREPPILOT_SESSION_SECRET` and `PREPPILOT_ENCRYPTION_KEY`. Keep them
in a password manager. Do not paste them into chat, git or a file in the repository.

- **Never change the encryption key** once secrets are saved. Secrets stored under another key
  cannot be read, so you would connect Google and enter the Gemini key again. Your applications
  are not affected.
- Changing the session secret signs everyone out. Changing the hash changes the password.

## 2. Move your data into Neon (once)

1. In Neon, copy the **direct** connection string (not the one with `-pooler`) and put it in
   `job-tracker\backend\.env` as `DATABASE_URL=...`. That file is git-ignored.
2. Stop PrepPilot. From `job-tracker\backend`:
   ```
   ..\..\.venv\Scripts\pip install -r requirements.txt
   ..\..\.venv\Scripts\python.exe -m app.copy_data
   ```
   It copies your local data into the empty Neon database and compares the row counts. It refuses a
   database that already has data, and it does not change your local file.
3. Keep the local file. It is your first backup.

## 3. Google: a "Web application" client

The desktop client you use locally will not work on a website.

1. In your Google Cloud project: **APIs & Services > Credentials > Create credentials > OAuth
   client ID > Web application**.
2. Under **Authorised redirect URIs** add `https://<your-service>.onrender.com/google/callback`
   (use the exact address of your service, with no trailing slash).
3. Copy the client ID and secret. They go into Render in the next step.
4. The Google Sheets API must be enabled, and your Google account must be allowed on the OAuth
   consent screen (add it as a test user if the app is in testing).

The app asks only for read-only Sheets access and your account's email.

## 4. Create the Render service

1. Render builds from your GitHub repository. In Render choose **New > Web Service**, pick the
   PrepPilot repository, and set: Runtime **Docker**, Dockerfile path `./Dockerfile`, Instance type
   **Free**, Health check path `/api/health`, and Auto-Deploy **Off** (deploys are manual). Name it
   `preppilot`; if the name is taken, pick another and use that in the addresses below. Enter the
   settings below by hand under Environment (`render.yaml` lists the same names for reference).
2. Render asks for each value marked `sync: false`:

   | Setting | Value |
   |---|---|
   | `PREPPILOT_PUBLIC_URL` | `https://<your-service>.onrender.com` |
   | `DATABASE_URL` | the Neon direct connection string |
   | `PREPPILOT_PASSWORD_HASH`, `PREPPILOT_SESSION_SECRET`, `PREPPILOT_ENCRYPTION_KEY` | from step 1 |
   | `PREPPILOT_GOOGLE_CLIENT_ID`, `PREPPILOT_GOOGLE_CLIENT_SECRET` | from step 3 |
   | `PREPPILOT_ADMIN_EMAIL` | your Google address: you become the admin who invites people |
   | `PREPPILOT_INVITE_ONLY` | `true` (the default). `false` lets anyone with a Google account join |
   | `PREPPILOT_SHEET_TEMPLATE_URL` | the template Sheet's address, so new people can Make a copy (see `docs/new-user-setup.md`) |

3. Deploy. The first build takes a few minutes. The service must show as live and pass its health
   check (`/api/health`).

If the service starts and stops, open its logs: a bad setting stops it with a plain message that
names the setting but never shows a value.

## 5. First use

1. Open the address, sign in with your password.
2. **Settings > Connect Google**, approve, and you are sent back to the app.
3. Check the sheet address in Settings, then wait for or trigger a sync.
4. Add the site to your phone's home screen if you like.

## 6. Let someone look (view only)

To let a relative see your dashboard and applications without being able to change anything:

1. In PrepPilot open Settings, then Sharing, and add their Google address. No redeploy is needed.
2. If your Google OAuth consent screen is in **Testing**, also add their address under **Audience /
   Test users** in Google Cloud, or Google will refuse them before the app is reached.
3. They sign in with Google, then open **Shared with me** and pick your tracker. An address you
   shared with may join even on an invite-only site. They never learn your password.

They can see the Dashboard and Applications (including notes and salary). They cannot see contacts,
message text, follow-ups, Settings or your Google details, and they cannot change anything: the
server refuses it, not just the page. To remove access, delete their address under Settings, then Sharing;
their view ends at once. Their session otherwise lasts 7 days, and changing the session secret signs
them out too.

## 7. Day to day

- **Update the app:** merge a pull request, then in Render choose **Manual Deploy > Deploy latest
  commit**. Database changes (migrations) run on start.
- **Sign out** with the button in the top bar. A session lasts 7 days.
- **Forgot the password or lost a device:** run step 1 again, set the new `PREPPILOT_PASSWORD_HASH`
  and `PREPPILOT_SESSION_SECRET` in Render, and redeploy. Everyone is signed out.
- **Two-step verification:** turn it on for your Render, Neon, Google and GitHub accounts. The site
  itself has only a password.

## 8. Backups and restore

The hosted app does not write backup files. You have two layers:

- **Neon's own history.** The free plan keeps a short window (check how long) that you can restore
  from in the Neon console.
- **Your own copy.** From a computer with the PostgreSQL client tools installed:
  ```
  pg_dump "<Neon direct connection string>" --no-owner -Fc -f preppilot.dump
  ```
  Store the file somewhere private (not in the repository: `*.dump` holds personal data). Do this
  after big changes, and now and then.
- **Restore** into an empty database (a new Neon branch or database):
  ```
  pg_restore --no-owner -d "<new connection string>" preppilot.dump
  ```
  Then point `DATABASE_URL` at it and redeploy. The saved Google token and Gemini key are stored
  encrypted and restore with the rest, but only work with the same `PREPPILOT_ENCRYPTION_KEY`.
- Your original local SQLite file from step 2 is also a full copy as of that day.

## 9. Taking it down

Delete the Render service (the site disappears at once) and, if you want the data gone, the Neon
project. In Google, **Settings > Disconnect** first revokes the app's access; you can also remove it
under your Google account's security settings.

## 10. Checks that run for you

CI builds this image on every pull request and starts it in hosted mode, checking that the health
check answers, the sign-in page appears and the API refuses a request without a session. That
cannot prove a real Render deploy works, so the first deploy is yours to watch.
