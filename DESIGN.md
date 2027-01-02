# PrepPilot design

The visual and interaction rules for the job-tracker frontend (`job-tracker/frontend`). Requirements stay in `INTENT.md` and `spec.md` §11; this file records how the UI looks and why.

## Direction

A quiet, dense work tool, closer to Linear or a good spreadsheet than to a marketing dashboard. One person scans the same 20–200 rows daily, so the design favours scan speed, stable layout and low visual noise.

- **Forest and orange theme.** Two main colours (chosen 2027-01-02): forest for the sidebar, links and focus (`--sidebar`, `--accent`), orange for primary buttons and the selected nav item (`--highlight`). Cream and pale tints (`--bg`, `--tile-*`) support them. In dark mode the link and focus colour is a light orange. Status colours are unchanged.
- **Stage-coloured statuses.** Status badges are tinted pills with a stage-coloured dot and border (the status filter, board and chart use the same colours), grouped by stage: blue (Applied, Referral Requested), violet (Assessment, Assessment Submitted, up to interviews), green (Offer, Accepted), red (Rejected), grey (the rest). The label always stays. These `--tone-*` tokens are separate from the reserved `--status-*` colours, which are for Needs review, overdue, errors and the chart (spec §11.6, amended 2026-12-16).
- **Stage colours carry through.** The same five families colour the dashboard's pipeline strip (one segment per stage, each a link to its list) and the By status bars (`--stage-*` tokens, 3:1 on the surface, tested). Counts and labels are always printed, and hovering or focusing one stage quiets the others.
- **Tiles are links.** Each stat tile opens the list behind its number.
- **Flat surfaces.** Hairline borders, a faint tint and spacing separate areas; lists inside a card use spacing, not dividers (data tables keep their row lines). Shadows appear only on floating things: popover, dialog, panel.
- **No nested cards.** Kanban lanes are tinted areas; only the application cards carry a border.
- **System font.** `system-ui`, 14px base, tabular numerals (`.num`) for dates and counts. No web font, no new dependency.

## Layout

- Left sidebar (216px; a 56px icon rail below 1024px) holds navigation: Dashboard, Applications, Settings. A slim sticky top bar holds Quick Add and the Light / Dark / System switch.
- Content is up to 1480px wide. The page title, then one toolbar (search, Status popover, Needs review toggle, view switch), then a meta line with the count.
- Table rows are 44px and single-line with ellipsis. The header is sticky. The company is a bold text button that opens the side panel.
- The side panel slides in from the right (sticky header and save footer). Quick Add and confirmations are centred dialogs.

## Tokens

All in `src/tokens.css`; `tokens.test.ts` checks the contrast pairs and that both dark blocks match.

| Group | Tokens |
|---|---|
| Surfaces | `--bg`, `--surface`, `--sunken` |
| Text | `--text`, `--text-muted` (4.5:1 on every surface it sits on) |
| Lines | `--border` (decorative), `--control-border` (3:1, inputs and buttons) |
| Accent | `--accent`, `--accent-hover`, `--accent-soft`, `--on-accent` |
| Type | `--text-xs` 12, `--text-sm` 13, `--text-base` 14, `--text-md` 16, `--text-lg` 20, `--text-xl` 24; headings tighten with `--tracking-*` |
| Shape | `--radius-sm` 6, `--radius` 8, `--radius-lg` 12 |
| Spacing | `--space-1` to `--space-7`: 4, 8, 12, 16, 24, 32, 48 |
| Overlays | `--overlay` (backdrop), `--glass` (blurred top bar) |
| Depth | `--shadow-sm`, `--shadow-md`, `--shadow-lg` |
| Motion | `--ease-out`, `--dur-fast` 150ms, `--dur` 180ms |

Themes: light, dark, and system (the dark block is duplicated for `prefers-color-scheme`; the test keeps the copies identical).

## Components

- **Buttons** (`global.css`): default is secondary (bordered); `.btn-primary` is the one main action per area; `.btn-quiet` is for low-emphasis actions; `.btn-icon` is square and needs an `aria-label`.
- **Icons** (`components/Icon.tsx`): one authored SVG set, 24 viewBox, 1.75 stroke, `currentColor`. No glyphs as icons.
- **Empty states** (`components/EmptyState.tsx`): icon, one-line title, optional hint and action. Used for empty, no-match and placeholder pages.
- **Status filter**: a popover checklist (15 statuses), with removable chips for the active ones. Esc and outside click close it.
- **Forms**: labels above, `--control-border` on inputs, grouped into Job, Dates (two columns) and Notes.

## Motion

Short and purposeful, compositor-only (`opacity`, `transform`). Dialog pop from scale .97 (180ms), panel slide 24px (180ms), popover fade (150ms), buttons press to scale .98, skeletons pulse. Nothing animates on keyboard actions or on data refresh. `prefers-reduced-motion` collapses every animation and transition.

## Accessibility

WCAG 2.2 AA: visible focus ring on every control, 44px row targets, `aria-live` for counts and moves, headings in order (the Kanban board has a screen-reader-only `h2`), labels kept in the icon rail, and no information by colour alone.

## Not doing

Gradients, glassmorphism (the one exception is a light blur behind the top bar, panel header and dialog backdrops), decorative illustration, oversized headings, extra rounding, and a component library. Charts and the Dashboard stay out of scope until their milestone.
