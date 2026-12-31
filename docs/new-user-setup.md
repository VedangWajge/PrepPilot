# Setting up PrepPilot for a new person

PrepPilot reads each person's own Gmail through a small Google Apps Script that lives in that
person's own Google Sheet. PrepPilot never sees their mailbox. It only reads the Sheet.

## For the owner (once)

1. **Make the template Sheet.** Copy your own tracker Sheet, then:
   - delete every application row but keep the header row and any formulas;
   - open Extensions, then Apps Script, and paste in `job-tracker/apps-script/Code.js`;
   - choose Share, then "Anyone with the link", role **Viewer**.
2. **Set `PREPPILOT_SHEET_TEMPLATE_URL`** on Render to the Sheet's address
   (`https://docs.google.com/spreadsheets/d/<id>/edit`). People then get a **Make a copy** button.
3. **Add each invitee as a test user** in Google Cloud (OAuth consent screen, Test users) while the
   app is in Testing mode. Without this Google refuses their sign-in.
4. **Invite them** under Settings, then People. Set `PREPPILOT_ADMIN_EMAIL` to your address and keep
   `PREPPILOT_INVITE_ONLY` true (or leave it unset: unclear values mean true).

## For each invitee (about five minutes)

1. Sign in with Google.
2. On the dashboard, follow **Get started**:
   1. connect your Google account;
   2. press **Make a copy** to get your own tracker Sheet;
   3. paste that Sheet's link into PrepPilot;
   4. in the Sheet choose Extensions, then Apps Script, pick `setup` and press Run.
3. Google shows "Google hasn't verified this app". This is your own copy of the script running on
   your own account. Choose Advanced, then Go to project, and allow it.
4. Press **Sync now**.

If your copy came without the script, use **The script is missing or empty?** in step 4, or
Settings, then Gmail reader, to copy it. Paste it over everything in Apps Script, Save, run `setup`.

## When something fails

| Message | What to do |
|---|---|
| Does not have the tracker's columns | Use Make a copy on the template rather than a new Sheet. |
| No applications yet | Run `setup`, or type one row in by hand, then sync again. |
| Could not find that sheet | Check the link and that you connected the Sheet's own Google account. |
| Not allowed to open that sheet | Connect the Google account that owns the Sheet. |

Known limits: dates use India time for everyone; this has not been run against real Google yet.
