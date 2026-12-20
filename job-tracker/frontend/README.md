# PrepPilot job tracker: frontend

React 18 + TypeScript + Vite. The backend serves the built files, so the app opens at
<http://127.0.0.1:8765/> with a session token already in the page. There is no separate dev server:
the backend only accepts its own host and origin (spec §12.2, T1).

## Build and run
```
cd job-tracker/frontend
npm ci
npm run build          # writes dist/ (ignored by git)
```
Then start the backend (see its README) and open <http://127.0.0.1:8765/>. While editing, run
`npm run dev` (rebuilds on every save) and reload the page.

## Checks (CI runs all of them)
```
npm run lint           # ESLint; bans dangerouslySetInnerHTML, innerHTML and insertAdjacentHTML (T6)
npm run typecheck
npm test               # Vitest; includes the colour-contrast checks on src/tokens.css
npm run build
```

## End-to-end and accessibility tests
```
npm run build
npx playwright install chromium     # once; or use an installed Edge, see below
npm run e2e
```
Playwright (`e2e/`) starts a **throwaway backend** (`e2e/server.py`) on port 8791 with a temporary
database and no Google connection, so it never touches your real data or your real Google account.
It refuses port 8765. `exit-criteria.spec.ts` covers the Phase 1 proofs (a manual entry on the
dashboard and Kanban, a keyboard-only Kanban move, a message kept word for word, a follow-up marked
done). `accessibility.spec.ts` runs axe-core (WCAG 2.0 to 2.2 A and AA) on every page in light and
dark, and fails on serious or critical problems.

On a machine with Edge or Chrome, skip the download: set `E2E_CHANNEL=msedge` (or `chrome`) and,
if `python` is not the right one, `E2E_PYTHON` to the Python that has the backend's requirements
(on Windows: `.venv\Scripts\python.exe`). CI runs the same tests in the `e2e` job.

## What is here
- `src/tokens.css`: the design tokens (spec §11.6), light and dark. `tokens.test.ts` recomputes
  the contrast ratios from this file, so changing a colour fails the test if it drops below the
  standard.
- `src/api/client.ts`: the only way to call the backend. It adds the session token, only for
  `/api/` paths, and turns error responses into `ApiError`.
- `src/components/`: the app shell (skip link, navigation, theme button) and the outlined
  `StatusChip` (icon + label, never colour alone).
- `src/lib/safeUrl.ts`: links from emails and notes render only for http, https and mailto.
- `src/pages/`: Settings shows the backend status. Applications is the table or Kanban board (the switch remembers your last choice) with filters and sync, Quick Add (top bar or `N`, in `components/QuickAdd.tsx`), and a side panel (`applications/panel/`) to edit one application, change its status, clear its review flag, take or keep Sheet changes, and read its history. Dashboard is still a placeholder
  until the next step.

Versions are pinned exactly in `package.json`, and `package-lock.json` is committed.
