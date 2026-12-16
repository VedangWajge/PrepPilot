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
