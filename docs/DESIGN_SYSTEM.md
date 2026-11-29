# GarageBol design system (V2.5 refinement)

A mechanic-first interface: large touch targets, one obvious next action per screen, calm colour, and the same look everywhere.
It is built on the existing Tailwind 4 setup - no new UI dependency. Everything lives in two places: tokens in
`frontend/src/index.css`, components in `frontend/src/components/layout/ui.tsx`. Change one and every screen follows.

## Tokens (`index.css`)
| Group | Tokens | Notes |
|---|---|---|
| Surface | `--bg --panel --panel-2 --line --faint` | page, card, tinted/hover, border, disabled |
| Text | `--ink --ink-soft` | primary, secondary |
| Brand | `--brand --brand-dark --brand-soft` | actions, links, selected state |
| Status | `--ok --wait --bad` + `-soft` | success, attention/warning, error |
| On-colour | `--on-brand --on-ok --on-bad` | text/icons placed ON a filled brand/ok/bad surface (white in light, near-black in dark) |
| Navigation | `--nav --nav-ink` | the sidebar is dark in both themes |
| Depth | `--shadow-card --shadow-pop` | cards get a hairline shadow; dialogs a larger one |

Light is the default; dark follows the OS unless the user picks a theme in Settings (`data-theme`).

**Contrast is checked, not assumed.** Every text/surface pair that the UI uses was computed against WCAG AA (4.5:1) in both
themes; the lowest is 4.75:1. (The check found real V2 problems in dark mode - white text on the green Confirm button was 2.1:1 -
which is why the on-colour tokens exist. Re-run the check if you change a colour.)

## Scales
- **Spacing:** Tailwind's 4 px scale, used as 4 / 8 / 12 / 16 / 24 / 32 (`1 2 3 4 6 8`). Cards `p-4` (phone) / `p-5`; gaps between blocks `gap-4`/`gap-6`; page gutters `px-4 sm:px-6 md:px-8`.
- **Radius:** `lg` (8 px) controls, `xl` (12 px) cards and dialogs, `full` chips, badges and the microphone.
- **Typography** (`@utility` classes): `t-display` 28/34 (hero numbers) · `t-title` 22/29 (page title) · `t-heading` 16/24 (card title) · `t-body` 15/24 · `t-small` 13/20 · `t-label` 12/16 uppercase (section labels). Body is 15 px. Latin, Devanagari and Gujarati use Inter then Noto Sans / Noto Sans Devanagari / Noto Sans Gujarati.
- **Breakpoints:** phone (default) · `sm` 640 · `md` 768 (sidebar appears, bottom navigation disappears, job list becomes a table) · `lg` 1024 (Speak page becomes two columns) · content max width 5xl–6xl.
- **Touch targets:** at least 44 px (`min-h-11`); `sm` buttons (36 px) are used only for secondary actions inside cards.
- **Motion:** 150 ms transitions, a 220 ms entrance, a pulsing microphone ring. All of it is switched off by `prefers-reduced-motion`.

## Components (`ui.tsx`)
`Button` (primary / secondary / success / danger / ghost × sm / md / lg, `loading`) · `IconButton` · `Card` · `SectionLabel` ·
`Badge` (neutral / brand / ok / wait / bad, optional dot) · `StatusBadge` · `DemoBadge` · `Chip` · `Field` + `inputClass` ·
`Notice` (error / warn / ok / info, dismiss + actions) · `EmptyState` · `Skeleton` / `ListSkeleton` / `Spinner` ·
`PageHeader` · `Modal` + `ConfirmDialog` · `Stepper`.

- **Modal:** `role="dialog"`, `aria-modal`, labelled by its title; Escape and a backdrop click close it; focus moves to the safe
  button, Tab/Shift+Tab stay inside, and focus returns to the opener. Destructive confirmations focus *Keep*, not *Delete*.
- **Status is never colour alone:** every badge has text, the stepper shows a tick for finished steps, fields say "check this" / "needs input".
- **Feedback:** success and error use `Notice` with the right ARIA role (`alert` for errors, `status` otherwise).
- **Loading:** skeletons shaped like the content (`aria-busy`), never a blank screen.
- **Empty states** say what to do next, and where a number cannot be real (revenue before prices are set) they say why instead.

## Layout
- **Shell:** a deep-navy sidebar (brand, *Workshop*: Dashboard / Speak a Job / All Jobs / Workshop Vocabulary, *Account*: Settings, a privacy reminder) from `md` up on a warm off-white workspace with white cards and electric-blue actions; a slim header and a five-item bottom navigation (with a raised microphone) on phones. There is deliberately **no Customers entry**: GarageBol does not collect customer names or phone numbers. The **Speak a Job** page also holds the read-back `AssistantPanel`; the **Jobs** table appears from `lg` up (below that, cards).
- **Dashboard:** greeting, one primary "Speak a new job" action, four counts (today / pending / in progress / completed), a revenue block, recent jobs, quick actions. Revenue is shown **only** when the server derives it from completed, non-demo, fully priced jobs at the garage's own prices; otherwise the block explains what is missing. No other analytics exist, and none are invented.
- **Speak a job** (the centrepiece): stepper (Record → Transcribe → Review → Confirm) and a state badge (Ready to record / Recording / Uploading & transcribing / Interpreting / Needs correction / Ready for confirmation / Saving / Saved / Needs attention). Left: language control, microphone with a real-level waveform, the active engine in one discreet line, typed fallback. Right: the latest transcript (large, with a language and engine chip), the job card, the read-back directly above the confirm bar. Technical metadata is collapsed under **Diagnostics**.
- **Job card:** vehicle number and vehicle (brand + model), complaints and requested work in separate lists, an "add" control fed by the vocabulary, issues, the vehicle-number check, the read-back, and the confirm bar (sticky above the navigation on phones). Prices appear only when a real price is attached; nothing is estimated.
- **Jobs:** search with a clear button, status filters (`aria-pressed`), a result count, and one list that is a table on desktop and cards on phones (a single DOM, so nothing is duplicated for screen readers).
- **Settings:** language, speech engine, **correction memory and vocabulary** (what is remembered, what would be sent as hints), device capabilities, theme, garage profile, price list, privacy.

## Accessibility checklist (what is enforced by tests or checked)
Skip link · landmarks (`nav`, `main`) · every control has an accessible name · focus ring on every interactive element · modal focus handling · `aria-live` on job counts and status · no horizontal scroll at 390 px on any page (checked in a real browser) · reduced-motion support · contrast ≥ 4.5:1.
Not tested: screen readers (NVDA/VoiceOver/TalkBack), Safari, real touch devices.

## V2.5 refinement
- **One content column:** every page uses `.page` (max 72rem) and the same gutters; the sidebar is 15rem.
- **Speak a Job:** from `xl` the recorder (language, microphone, typed alternative) stays on the left while the transcript, job preview and read-back appear on the right; below that everything is one column. The stage around the microphone is tinted by the real state (recording red, working blue, ready to confirm green). The waveform still shows the real microphone level. The vehicle number is shown plate-style; confirm sits in its own panel.
- **Lists:** jobs are one divided table from `lg` up (stacked rows below), with boxed plate numbers and a hover/focus accent; vocabulary entries use the same pattern and mark your own words "Yours" (built-in words are neutral, read-only chips).
- **Settings:** nine sections in a fixed order with a section index (sticky from `lg`, a scrolling row below); voice speed uses a styled slider; prices are an aligned table; appearance is three selectable cards.
- **Tabs** are underline tabs; **Toggle** has a `hideLabel` option for list rows.
