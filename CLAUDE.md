# CLAUDE.md — Portfolio Vue Frontend

A Vue 3 productivity + portfolio web app combining task management, habit tracking, statistics, and a personal portfolio showcase.

Backend code located at
https://github.com/philwing100/portfolio-backend (local: `D:\Dev\portfolio-backend`).

**How to connect to every service (backend API, Supabase, Google, Vercel, GitHub, local tools, test fakes): see `CONNECTORS.md` in the backend repo** (`D:\Dev\portfolio-backend\CONNECTORS.md`, [on GitHub](https://github.com/philwing100/portfolio-backend/blob/main/CONNECTORS.md)). Never print or commit secrets.

Tickets/backlog: `D:\Dev\portfolio-tasks` (dashboard at http://127.0.0.1:4000). UI tests: see Tests below (agents run only the relevant specs, never the full suite).

**Finished tickets go to `main`.** A ticket counts as done only once its branch is merged into `main`. Finish on the feature branch (relevant specs pass, lint and build clean), merge it into `main`, then move the ticket to `tasks/done/` with the merge commit noted. Don't leave done work on unmerged branches. Pushing `main` deploys to Vercel, so ask the user before pushing.

Read your caveman skill.
---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Framework | Vue 3 + Vue Router 4 + Vuex 4 |
| UI | Plain Vue components and CSS (no UI library; Vuetify was installed but unused and removed in T-014) |
| HTTP | Axios (with auth interceptors) |
| Icons | FontAwesome 6 SVG (`<font-awesome-icon>`, all icons registered in `src/icons.js`; no icon font/CDN, see `src/components/UI.md`) |
| Drag-and-drop | vuedraggable |
| Build | Webpack 5 via Vue CLI 5 (maintenance mode), Node 26 (`engines`, `.nvmrc`) |
| Other | lodash, vue-color |
| Android app | Capacitor 9 (`capacitor.config.json`, `android/`), `@capgo/capacitor-updater` self-hosted OTA, see README → Android app (T-023) |
| Tests | Playwright (installed Microsoft Edge), fake backend in the browser |

---

## Project Structure

```
src/
  views/           # Page-level components
  components/      # Feature-grouped reusable components
    CalendarComponents/
    ListItems/
    HabitComponents/
    LearnComponents/   (Pomodoro, PiP)
    StatsComponents/
    KanbanComponents/  (KanbanBoard)
    AboutMeComponents/
    SettingsComponents/
    SidebarComponents/
    GeneralComponents/
  router/
    index.js           # Router setup + auth guard
    dashboardRoutes.js # / and /about-me
    accountRoutes.js   # /login and /settings
    generalRoutes.js   # /Streaks, /Stats, /projects/:slug
  store.js         # Vuex store (user, token, isAuthenticated)
  api.js           # API helper functions
  axios.js         # Axios instance with JWT interceptor
  date.js          # Date utility helpers (UTC-safe)
  recurring.js     # Recurring-task rules: matching, instances, storage (T-006)
  toast.js         # App-wide toasts (showToast/dismissToast), rendered by ToastHost.vue (T-034)
  dialog.js        # Dialog keyboard/focus rules (Escape, Tab trap, focus return) for GenericModal + Drawer (T-037)
  theme.js         # Colour values JS needs (DEFAULT_ITEM_COLOR, DANGER_COLOR, SUCCESS_COLOR); CSS uses globals.css tokens (T-037)
  daySync.js       # Dashboard day saves: unsent-edit markers, retries, newer-wins on load, status (T-039)
  streaks.js       # Habit streaks: API row mapping, streak rules, logged-out storage (T-036)
  googleCalendar.js # Google Calendar connection client (status/connect/disconnect/settings)
  backup.js        # Settings → Your data: build + download the JSON backup (T-035)
  backupFormat.js  # Backup file format, validation and device-part restore (T-042; no imports, Node-testable)
  main.js          # App entry point (imports views/cssViews/globals.css, starts token refresh timer)
  api/cardAudio.js # T-018 card audio client (/card-audio/*)
  tts/             # T-018 car audio: textCleanup, clipPlan, oggOpus, kokoroRenderer, prepareCarAudio, carAudioSettings
scripts/
  render-car-audio.mjs # T-018: renders the shared car clips into public/car-audio/ (Node + Kokoro + ffmpeg)
public/car-audio/  # T-018 shared clips: phrases/, numbers/0..500, fx/chime-5s + bed-55, manifest.json
e2e/               # Playwright UI tests (see e2e/README.md)
  support/mock-api.js  # Fake backend (intercepts http://localhost:3000/api/**)
  support/mock-flashcards.js  # Fake flashcard decks/cards for mockApi (`mockApi.flashcards.addSet({ title, studySettings, cards })`)
  support/fixtures.js  # mockApi, login(), ymd()
```

---

## Routing

| Path | View | Auth Required |
|------|------|:---:|
| `/` | Dashboard | No |
| `/board` | Board (kanban for a day + Backlog) | No |
| `/login` | Login | No |
| `/about-me` | AboutMe | No |
| `/Streaks` | Habits | No |
| `/Stats` | Stats | No |
| `/settings` | Settings (theme, recurring tasks, Google Calendar, your data) | No |
| `/projects/:slug` | ProjectDetail | No |
| `/study` | Study (home) | No |
| `/study/folder/:id` | Study (folder drill-down) | No |
| `/study/session` | StudySession | No |

Auth guard is in `router/index.js` `beforeEach`. Routes with `meta.requiresAuth: true` redirect to `/login`.

---

## State Management

**`src/store.js`**

```
state: { user, isAuthenticated, token }
```

- `SET_USER` / `LOGOUT` / `SET_TOKEN` — mutations
- `checkAuth()` — refreshes the token if it is a day old (`ensureFreshToken`), then hits `/auth/check-auth`; logs out only on 401/403 (offline keeps the decoded user)
- `handleGoogleLogin()` — extracts JWT from URL params after OAuth redirect
- `logout()` — calls `/auth/logout`, clears state + localStorage

Token is persisted in `localStorage('token')` and injected by axios interceptor on every request.

**Token refresh (`src/axios.js`, T-004):** sessions last 4 days and slide. `refreshToken()` (single-flight `POST /auth/refresh`, sends the current token too, so it works when the cross-site cookie is blocked); `ensureFreshToken()` refreshes once the token is ≥ 24 h old; `startTokenRefreshTimer()` checks hourly and when the tab becomes visible; the response interceptor refreshes once and retries on 401, logs out if that fails. Offline errors never log out.

---

## Backend / API

**Base URL** (`src/apiBase.js`, used by `axios.js` and `SignUp.vue`):
- `VUE_APP_API_URL` if set at build time
- Dev server opened over the LAN (phone live reload): `http://<that host>:3000`
- Android app: production (its page is `https://localhost`, so never decide by hostname alone)
- `localhost`: `http://localhost:3000`; otherwise production `https://portfolio-backend-pi-liart.vercel.app`
- All calls go through `/api` prefix

**`src/api.js` key functions:**
- `createList(listData)` — POST `/lists/`
- `getList(identifier)` — POST `/lists/` (filter by `parent_page` + `date`)
- `getStreaks()` / `updateStreak(habit)` / `incrementStreak(id)` / `deleteStreak(id)` — POST `/streaks/` (rows are snake_case; map with `fromApi` in `src/streaks.js`)
- `axiosGet(url, params)` / `axiosPost(url, action, data)` — generic wrappers

List payload shape: `{ parent_page, date, lists: [{ title, visible, color, items: [...] }] }`

Item fields: `textString, scheduledDate, scheduledTime, scheduledStartTime, scheduledEndTime, taskTimeEstimate, color, dueDateCheckbox, dueDate, complete`, plus `status` ('todo' | 'in-progress', kanban; `complete` wins) and `recurringTaskId`/`recurringDate` (instances of a recurring rule). `recurringTask`/`recurringFrequency` are legacy display fields.

Task metadata (T-012, `src/taskMeta.js`, all optional so older items keep working): `itemId` (stable UUID from T-010; the task's id on days, in the backlog and on board cards), `description`, `createdAt` (older items get it on their next save, not on load), `updatedAt`, `completedAt` (set/cleared with `complete` via `setComplete`), `attempts` and `history` (`[{ date, outcome: 'completed'|'missed'|'moved' }]`, max 50), `source` (`manual`/`backlog`/`recurring`), `boardRank` (T-058, below). A task moved off a past day unfinished counts one attempt (`leaveDay`); this happens only on a user action: **Move to today** (roll-over bar above a past day's list) or **Backlog** (item editor / board card). Moves keep id, description, attempts and history.

`parent_page` values: `dashboard` (one list object per day) and `recurring-tasks` (date `2000-01-01`: the recurring rules + ledger).

**`src/googleCalendar.js`** — `getGoogleStatus()`, `startGoogleConnect()` (navigates to the consent URL from `POST /google-calendar/connect`), `disconnectGoogle()`, `saveGoogleSettings(section, value)`, `listGoogleCalendars()`. Google tokens never reach the frontend. Sync features: T-009 (Google events shown in the calendar views) and T-010 (scheduled tasks pushed to a "Portfolio tasks" Google calendar) — in progress on branches `gcal/import` / `gcal/export`.

**`src/api/flashcards.js`** — Flashcard REST client (proper REST, not action-based):
- `flashcardApi.getSets()` — GET `/flashcards/sets`
- `flashcardApi.getSet(id)` — GET `/flashcards/sets/:id` (includes all cards + SM-2 state)
- `flashcardApi.createSet(set)` / `updateSet(id, set)` / `deleteSet(id)`
- `flashcardApi.addCards(setId, cards)` / `updateCard(id, card)` / `deleteCard(id)`
- `flashcardApi.reviewCard(cardId, rating)` — POST `/flashcards/cards/:id/review`
- `normalizeSet(backendSet)` / `normalizeCard(c, setId)` / `normalizeAnkiResponse(d)` — shape adapters
- Folders have no backend support; `folderId` + `options` are stored as JSON in the set's `description` field
- Per-deck study settings (T-017): `set.studySettings.promptSide` ('term' | 'definition' | null = global default) ↔ backend `study_settings.prompt_side`. Session cards carry `card.promptSide`, from `buildSession` or from `set_study_settings` on mixed-deck rows in `normalizeCard`
- Rating map: frontend 0-3 → backend grades `[1,3,4,5]` (Again=1/fail, Hard=3, Good=4, Easy=5)

**`src/api/cardAudio.js`** (T-018) — `cardAudioApi.getDeckStatus(setId, voice)`, `uploadClip({ cardId, side, voice, contentHash, blob })` (raw `audio/ogg` PUT; 409 = card changed), `fetchClip(cardId, side, voice, contentHash?)` (Blob, owner only), `deleteDeckAudio(setId, voice?)`, `getUsage()`.

**Missing backend routes** (needed for full feature parity):
- `GET /flashcards/sets` should include `due_count` per set (avoid N+1 card fetches for counts)
- `GET /flashcards/study` should include `set_id` per card (needed to route review updates)
- Folder CRUD endpoints (`/flashcards/folders`) — currently handled client-side via localStorage

---

## Authentication Flow

1. User hits `/login` → clicks "Sign in with Google"
2. Redirects to `{baseURL}/auth/google` (Google OAuth)
3. Backend redirects back with `?token=...` in URL
4. `handleGoogleLogin()` action stores token → localStorage + Vuex
5. Axios interceptor adds `authorization: <token>` to all requests

**Android app (T-023, `src/native.js`):** Google blocks OAuth in the WebView, so "Sign in with Google" opens
`{baseURL}/auth/google?client=app&challenge=...` in the system browser (`@capacitor/browser`). The backend redirects
to `com.phillipring.portfolio://auth?code=...`; `initNativeApp` (main.js) catches it (`App` `appUrlOpen`, or
`getLaunchUrl` on a cold start), closes the browser and trades code + PKCE verifier at `POST /auth/app/exchange`.
Google Calendar connect also opens in the system browser and reloads the status when it closes. All of this is a
no-op on the website (`isNative()` false).

---

## Theming

CSS custom properties on `:root`: `--primaryColor`, `--secondaryColor`, `--accentColor`.  
Persisted in `localStorage('siteColors')` as JSON. Applied on app mount.  
`--tap-target-min` (44px, `globals.css`): minimum size for buttons/links on phones (`@media (max-width: 768px)`); the e2e mobile check (`expectFitsMobile`, `e2e/README.md`) fails under 40px.  
Design tokens (T-037, `globals.css`, fixed, not user-editable): `--color-danger` / `--color-danger-hover` / `--color-on-danger`, `--color-success`, `--color-error-text` (error text on dark backgrounds), `--color-focus` (focus rings); `--radius-sm|md|lg`; `--space-1`…`--space-5`; `--font-size-sm|md|lg`. JS colour values live in `src/theme.js` (`DEFAULT_ITEM_COLOR` = the default list/event colour, `DANGER_COLOR`, `SUCCESS_COLOR`). Don't hard-code those colours anywhere else: `e2e/no-hardcoded-colors-unit.spec.js` fails. Buttons are `BaseButton`, modals `GenericModal` (`src/components/UI.md`).  

Every `var(--name)` must be defined (a token here, `--primaryColor` / `--secondaryColor` / `--accentColor` from Settings, or the component's own `--name:` / `:style` key); `e2e/css-variables-unit.spec.js` fails otherwise. There is no `--primary`: use `--primaryColor` (T-047).
Edited via the Settings page with `vue-color` color pickers.

---

## Local Storage Keys

| Key | Contents |
|-----|---------|
| `token` | JWT string |
| `siteColors` | `{ primary, secondary, accent }` (CSS colours; `App.vue` applies them to `:root` on start) |
| `lifecalendar-birth-date` | Birth date for Stats page |
| `pomodoro_state` | Timer state (duration, mode, timestamps); written by `Pomodoro.vue` and `PiP.vue` on every state broadcast, read on start so a reload keeps the timer (T-038) |
| `dashboard-list-object:YYYY-MM-DD` | Cached task list per day: `{ parent_page, date, lists, timestamp, synced?, baseTimestamp?, userId? }`. T-039: `synced: false` = edited here, not yet confirmed by the backend (only `userId`'s login sends it; missing = synced); `baseTimestamp` = the backend timestamp the copy was made from (`src/daySync.js`) |
| `dashboard-list-conflict:YYYY-MM-DD` | T-039: unsent local edits of a day kept aside when the backend's copy won on load (one per day; `keptAt`, `backendTimestamp`). "Use my version" in the notice restores it |
| `dashboard:calendarView` | Dashboard view: `day` / `week` / `month` |
| `board:view` | Board page view: `board` / `backlog` |
| `backlog` | `{ items: [{ id, textString, createdAt, iterationId?, description?, attempts?, history?, source? }], iterations: [{ id, name?, goal?, state?, closedAt?, summary? }], updatedAt, ordered }` — backlog tasks in display order (`src/backlog.js`; `ordered: true` since T-058, an older copy is sorted newest first once on load); `iterations` = week metadata (T-068) |
| `backlog:collapsed` | `{ [sectionKey]: true }` — collapsed backlog sections (`wk-YYYY-MM-DD` weeks, `backlog`), T-068 |
| `sidebar:desktop` | `{ open, width }` desktop sidebar state (migrates legacy `isSideBarExtended`) |
| `recurring-tasks` | `{ rules, ledger, stats, updatedAt }` local copy of recurring-task rules (+ per-rule stats, T-012) |
| `pomodoro_show_pip` | Pomodoro picture-in-picture preference |
| `study-data` | `{ folders, sets }` — all flashcard data |
| `study-review-queue` | T-019: `[{ id, userId, cardId, setId, rating, grade, reviewedAt, contentHash }]` — reviews waiting to be sent (`src/studyOffline/reviewQueue.js`) |
| `study-offline-decks` | T-019: `{ [setId]: { title, cardCount, savedAt } }` — index of decks kept offline (cards in IndexedDB `portfolio-study-offline` / `decks`) |
| `streaks` | `{ habits, updatedAt }` — logged-out habits (`src/streaks.js`); demo habits show only when nothing is stored |
| `backup:lastExportedAt` | ISO time of the last Settings → Your data backup download (T-035) |
| `car-audio-settings` | `{ voice }` — Kokoro voice for car audio clips (default `af_heart`, T-018) |

---

## Pages

### Dashboard (`/`)

**File:** `src/views/Dashboard.vue`

The primary productivity page. A view switch (`Day` / `Week` / `Month` / `Board`, remembered in `dashboard:calendarView`; in the top bar on mobile) picks how the selected date/period is shown. `<<` / `>>` move by day, week or month.

**Key components:**
- `DailyCalendar.vue` — 24-hour timeline with draggable events, current-time indicator (red line), pixel-based time slot rendering; clicking an empty slot opens `EventCard` to create a task (T-052: time snaps to the quarter hour, Enter saves, Escape cancels, a title is required)
- `ListElement.vue` — Task list with checkboxes, inline editing, drag-and-drop reordering; new tasks come from its quick-add field (`QuickAddTask.vue`, T-050: Enter adds and keeps the field ready, `N` focuses it; T-051: "Gym 6pm 45m" sets time/duration via `src/quickAddParse.js`)
- `Pomodoro.vue` — Work/break timer (50min work / 10min break default), circular SVG progress ring, supports PiP
- `DateInput.vue` — Date picker to navigate between days
- `WeekCalendar.vue` / `MonthCalendar.vue` (T-002) — Monday-start week grid (40 px/hour, all-day row) and 6-week month grid ("+N more"); clicking a day opens it. Fed by `calendarItems.js` (`itemsByDate`, `layoutLanes`). Range days load with at most 6 requests in parallel.
- `KanbanComponents/KanbanBoard.vue` (T-003) — To do / In progress / Done columns for the day's items (drag or arrow buttons); writes `status`/`complete`.
- Pomodoro shows only in the day view.
- **Phones (≤ 768 px, T-026):** Week shows a 3-day window from the selected date (`<<` `>>` and a sideways swipe move it by 3 days; the whole week, plus any days of the window in the next week, is still loaded); tapping a block opens `EventSheet.vue` (details + "Open day"). Blocks are at least 40 px tall. Month shows coloured dots and a count per cell; a tap selects the day and lists its items below the grid ("Open day" opens it); a swipe changes the month. Board columns snap one at a time; cards move with the arrow buttons or a long-press drag (`delay-on-touch-only`). Spec: `e2e/mobile-dashboard.spec.js`.

**Undo for deletes (T-034):** deleting a task (trash in the item editor), a whole list (× in the list menu) or a recurring rule (Settings) happens at once and is saved the normal way; a toast ("Task deleted", `List "<title>" deleted (N tasks)`, "Recurring task deleted") offers **Undo** for 6 s. Undo puts back the same object (`itemId`, metadata, position, list colour; a rule keeps its id, place and stats via `restoreRule`, the ledger was never touched) and saves again. Changing day, leaving the page or reloading drops the toast and the delete stands; Undo never writes into another day. Toasts: `src/toast.js` + `GeneralComponents/ToastHost.vue` (see `UI.md`). Spec: `e2e/undo-delete.spec.js`, `e2e/toast-unit.spec.js`.

**Item editor (`ListElement.vue`):** start/end/estimate, a **Description** textarea, created/done/missed info, repeat, **Backlog** (T-012) and delete. Rows show ≡ when an item has a description and ↻N for missed attempts. On a past day a bar offers **Move to today** for its unfinished tasks (not recurring instances). The calendar `EventCard.vue` edits the description too.

**Data flow:** For each date: paint from `localStorage('dashboard-list-object:<date>')`, then `getList({ parent_page: 'dashboard', date })`. Saves go to localStorage immediately and to the backend debounced. **Saves for a date are held until that date's backend load has succeeded** (`backendLoaded`/`heldSaves`, T-007) so a device without the day cached can't save its default list over real data. After the load, recurring-task instances due that day are added (`applyRecurringTasks`, T-006).

**Unsaved edits (T-039, `src/daySync.js`):** every local edit is stored with `synced: false` (+ `userId`, `baseTimestamp`) until `createList` resolves. A failed save is retried (5 s doubling to 60 s, on `online`, tab visible, app start via `startDaySync()` in `main.js`, login, and when the day is opened); only the newest stored copy is sent, one save per date at a time. On load, `reconcileDay` decides: a synced copy is replaced by a differing backend copy (as before); an unsent copy stays and is re-sent if the backend has nothing, still has the copy it was based on, or an older one; if the backend's is newer (another device), or the local copy was never matched against the backend (e.g. a list typed while a fresh device was loading), the backend wins and the local copy goes to `dashboard-list-conflict:<date>` with a notice (`DaySyncNotice.vue`, "Use my version" / "Dismiss"). A failed load keeps `backendLoaded` false and saves held, retries with the same back-off, and the day stays editable from the local copy (recurring instances wait for the load). The `DaySyncStatus.vue` pill (top row of Dashboard and Board) shows Offline / Saving… / Not saved yet · Retry, and leaving the page with unsent edits asks first (`beforeunload`). The week/month range load and the T-010 pull leave unsent days alone; `appendItemsToDay` (T-012) keeps a winning unsent copy. Spec: `e2e/dashboard-unsynced.spec.js`.

**`ListElement.vue` model sync (T-008):** it keeps its own copy of the lists and ignores only the exact echo of its own last emit (`lastEmitted`). Don't reintroduce a one-shot "internal update" flag: it dropped real data arriving in the same tick and caused blank lists to be saved over days.

**Mobile:** `activeMobileView` toggle switches between calendar and list (not shown simultaneously on mobile).

Day loading/saving (localStorage cache, backend refresh, saves held until the day's backend data has loaded,
recurring instances) lives in `src/mixins/dayLists.js`, shared with the Board page; sending, retries and the
unsent/synced rules live in `src/daySync.js` (T-039). Leaving the page saves the
last edit and sends pending debounced backend saves; a day's load waits for an in-flight save of that day.

---

### Board (`/board`)

**File:** `src/views/Board.vue`

Two views (switch top right, remembered in `board:view`):
- **Board** — `KanbanBoard.vue` for one day (prev/next/date picker), same data and saving as the dashboard (`dayLists` mixin).
- **Backlog** — `KanbanComponents/BacklogView.vue`: tasks not on any day. Add, delete (with confirm), edit a
  description (**Notes** expands the row), or move onto today / a day of the current week. Stored by `src/backlog.js` as list object `parent_page: 'backlog'`,
  date `2000-01-01` (+ localStorage `backlog`, newer copy wins). Moving to a day that isn't open loads that day
  first (backend when logged in) so nothing is overwritten; on failure the task stays in the backlog.
- **Weekly iterations (T-068, `src/backlogIterations.js`, re-exported by `backlog.js`):** the Backlog view is a
  list of collapsible sections: past weeks that still have planned tasks ("Ended"), **This week**, **Next week**,
  later weeks with tasks (or planned with **+ Plan a later week**, a `DateInput`), then the unplanned **Backlog**.
  A backlog item planned into a week (no day yet) has `iterationId` = `wk-` + that week's Monday
  (`iterationIdFor(date)`, `iterationRange(id)`), so the plan survives even if the metadata is lost; no
  `iterationId` (or an unknown one) = the Backlog section. Week metadata `{ id, name?, goal?, state?, closedAt?,
  summary? }` (state/summary for T-073) is `backlog.iterations`, saved as `lists[1]` ('Iterations', hidden) of the
  same backlog list object (one save, newer wins). `iterationId` is never carried onto day items. Each section
  shows its slice of the one item array (= rank, T-058): drag a row within or between sections (one vuedraggable
  `group`, long press on phones) or use **Move to** in the expanded row (weeks: bottom, Backlog: top); Alt+↑/↓ move
  within the section. `planItems(items, ids, iterationId, index)` does all moves. Headers (name, dates, count,
  goal; **Edit** renames / sets the goal, blank name = the default "This week" / "Next week" / "Week of 11 Jan")
  stick while their section scrolls by; collapsed sections are remembered in localStorage `backlog:collapsed`.
  Each section ends with **+ Create task** (inline field: Enter adds at the bottom and keeps it open, Escape or
  leaving it empty closes it; pasting several lines offers "Add N tasks?", one per line, max 50, bullets
  removed). The header Add field still adds to the top of the Backlog. Weekly only (two-week iterations would
  need ids not derived from a Monday). Spec: `e2e/backlog-iterations.spec.js`.
- **Search and quick filters (T-059):** `KanbanComponents/BoardFilterBar.vue` under the top row on both views: Search
  (title + description, any case), chips **Has notes**, **Missed before** (attempts > 0), **Hide done** and a **List**
  `Dropdown` (Board view only), "N of M tasks" (`role="status"`) and **Clear** when a filter is on; "/" focuses the
  search box when focus isn't in a text field. Rules and storage in `src/boardFilters.js`; the state is kept per tab in
  sessionStorage `board:filters` (survives day/view changes and a reload). `KanbanBoard` and `BacklogView` take a
  `filter` predicate: columns show "matching / total" and "No matching tasks"; the backlog hides rows with `v-show`
  (order and drag indexes untouched; Alt+↑/↓ move past the nearest visible row, T-077). Filtering never writes data; ◀ ▶ and drag still work on filtered cards.
  Phones: one row (search button that opens the field, the List menu, chips scrolling sideways). The page is a flex
  column so the bar's height comes out of the board. Spec: `e2e/board-filters.spec.js`.
- Board cards are keyed by `itemId`, show the description (3 lines) and missed attempts (↻N), the ◀ ▶ move
  buttons and a "⋯" `ContextMenu` (T-057, label "Actions for '<task>'"): **Edit** (opens the sheet), **Move to
  backlog** (T-012, `moveItemToBacklog` in the `dayLists` mixin), **Move to today** (on another day, not for
  recurring instances: `moveDayItem`, today loaded and saved first) and **Delete**.
- **Deleting (T-057):** the card menu's Delete, or **Delete** in the task sheet (edit mode), removes a day task
  at once (`deleteDayTask` → `removeDayItems`, saved by the mixin) and toasts "Task deleted" with **Undo**
  (`restoreDayTask`: the same object back in the same list at the same index; a lone blank row is replaced; a
  list that went meanwhile comes back). The Undo goes when the day changes or the page is left (T-034 rule).
  A deleted recurring instance stays deleted (its rule's ledger already lists the day). Focus moves to the
  next card. Backlog tasks still ask first (`ConfirmDialog`), also from the sheet. Spec: `e2e/board-delete.spec.js`.
- **Adding tasks (T-055):** a **+ Add task** button at the foot of every column (`KanbanBoard` `addEnabled`,
  emits `add(status)`) and, on phones, a round floating **+** (`board-fab`, both views; it moves up while
  toasts are shown so it never covers Undo). Both open `KanbanComponents/TaskSheet.vue` (bottom sheet on
  phones, dialog on desktop; see `UI.md`). Where it goes: the board's own day (`await dayLoad`, then
  `addItemToLists` into the chosen list; saved by the `dayLists` mixin; the card is scrolled into view and
  highlighted via `highlightId`), another day (`appendItemToDay`: loads that day first; on failure the
  sheet shows the error and keeps the text) or the backlog (`newBacklogItem` + `setDescription`,
  `commitBacklog`). Day items come from `newDayTask` (`src/backlog.js`: new id, `source: 'manual'`, start /
  estimate defaults like `dayItemFromBacklog`, Done = `setComplete`). "Add task" closes the sheet and
  toasts "Added '<task>' to <column> · <day>" (or "to the backlog") with **Undo** (another day:
  `removeItemsFromDay`, load-and-save like `appendItemsToDay`); "Add another" keeps it open and shows
  the same line with Undo inside the sheet. The Undo for the board's day is dropped when the day changes,
  and all of them when the page is left (T-034 rule). Spec: `e2e/board-add-task.spec.js`.
- **Ranking (T-058, `src/boardRank.js`):** a column shows cards by the item's `boardRank`, then the unranked ones in
  list/item order (so an old day looks as before). Dragging a card within a column or to a position in another one,
  or Alt+↑/↓ on a focused card, gives only that card a rank between its new neighbours (fractional); the column is
  renumbered (1024, 2048, …) when the card lands below an unranked card or the gap gets too small. Ranks are computed
  against the cards the column shows (`rankMove(neighbours, key, index)`), so it works with filters. Saved through
  the normal `update:lists` path; the dashboard lists keep their own item order. The ◀ ▶ buttons change the column and
  keep the card's rank. The backlog is shown in its array order: drag a row (long press on phones; not from its
  inputs) or Alt+↑/↓ on a focused row; a new task goes on top, a task moved there from a day goes at the bottom.
  Spec: `e2e/board-ranking.spec.js`.
- **Opening a task (T-056):** a click/tap on a card's body, or Enter/Space on a focused card, opens it in
  `TaskSheet` edit mode (`KanbanBoard` `openable`, emits `open(itemId)`; the card's buttons and the end of a
  touch drag don't). Save applies text, description, start/end/estimate and status in one go (`touch`,
  `setComplete` like `moveCard`), and a list change moves it to that list. A new Day moves the task:
  `leaveDay` + `appendItemsToDay` on that day first, then `removeDayItems` here; if that day can't be loaded
  or saved nothing changes and the sheet shows the error. A backlog row's text (`backlog-open`) opens it too
  (title, description; Where = Day schedules it like "This week…"). The meta line is `metaLine` in
  `taskMeta.js` (shared with `ListElement`). Spec: `e2e/board-task-detail.spec.js`.

---

### Login (`/login`)

**File:** `src/views/Login.vue` + `src/components/Login.vue`

Simple Google OAuth entry point. Redirects to the backend Google OAuth URL. On return, `handleGoogleLogin()` parses the token from the URL and stores it.

No form — just a "Sign in with Google" button.

---

### Habits (`/Streaks`)

**File:** `src/views/Habits.vue`

Daily and weekly habit tracker with streak counting.

**Key components:**
- `Habit.vue` — Single habit card showing name, streak count, goal progress, and completion toggle
- `HabitModal.vue` — Create/edit/delete modal for a habit (name, frequency, goal)
- `AddButton.vue` — Floating button to open create modal
- `DaysOfTheWeek.vue` — Day selector for weekly habits

**Data flow (T-036):** `src/streaks.js` maps the API's snake_case rows (`streak_id`, `current_streak`, `highest_streak`,
`last_updated`; camelCase as a fallback) to the habit shape `{ id, title, notes, goal, tag, currentStreak, highestStreak,
days, lastUpdated, color }`. `days` is a weekday bitmask (Mon = 1 … Sun = 64).
- Logged in: load with `getStreaks()` (the backend resets broken streaks). A failed load shows an error with **Retry**,
  never the demo habits. Create sends no id and uses the row the server returns; edit/delete use the server id.
- Check-in: `Habit.vue` emits `check-in` (it never mutates its prop); `Habits.vue` applies it optimistically, awaits
  `incrementStreak` and rolls back with a visible error if the request fails (silently on `success: false`, already done today).
- Saves/deletes are awaited; on failure the modal stays open with an error. `HabitModal` says "Create habit"/"Edit habit"
  and Save is disabled while the title is empty.
- Logged out: habits live in `localStorage('streaks')` with the same reset rule applied locally (`isStreakBroken`).
- Known limitation: the backend counts a check-in on its own (UTC) date, so in the evening west of UTC it lands on the next UTC day.

---

### Stats (`/Stats`)

**File:** `src/views/Stats.vue`

Life calendar visualization: a 91-row × 52-column grid where each cell = one week of a ~91-year lifespan. Row = age (row 0 "Birth" = the first year), a gap before every 10th year. Weeks lived are filled in; remaining weeks are empty. Clicking/tapping a square shows its age, week and dates in a line that sticks to the top of the page (`.calendar-selection`).

**Key components:**
- `LifeCalendar.vue` — Renders the grid, calculates weeks elapsed since birth date. Desktop/tablet: two halves (weeks 1–26, 27–52). Below 600 px (`matchMedia`, `compact`): one row per year, 52 small squares across, labels every 10 weeks/years (T-027). Rows carry `data-row`.
- `DateInput.vue` — Set birth date (persisted in localStorage); Stats enlarges it on phones via `:deep`.

Scrolls like every page (see Layout). With two halves, the squares shrink to fit the width (`--cell`, a container query on `.life-calendar-root`, T-040), so the whole grid fits beside the open sidebar at 1366 px. Specs: `e2e/stats.spec.js`, `e2e/stats-mobile.spec.js`, `e2e/page-scroll.spec.js`.

The visual gives a memento-mori perspective on time.

---

### Settings (`/settings`)

**File:** `src/views/Settings.vue`

Theme colours, recurring tasks, the Google Calendar connection and Your data (backup download).

**Key components:**
- `ColorPicker.vue` — Wraps `vue-color` for primary, secondary, and accent color selection; `Button.vue` — Save/apply. Changes update CSS variables on `:root` and persist to `localStorage('siteColors')`.
- `RecurringTasksSettings.vue` (T-006) — create/edit/pause/delete rules: every day, weekly on chosen days (`DaysOfTheWeek`), every N days, monthly on a day (29–31 → last day of short months). Logic in `src/recurring.js`; rules saved via the lists API (`parent_page: 'recurring-tasks'`) + localStorage. Instances are added when a day (today or later) is opened; a ledger prevents duplicates and resurrecting deleted instances. The item editor's "repeat?" menu creates a rule from an item. Each row shows the rule's stats (T-012): `state.stats[ruleId] = { completedCount, missedCount, lastCompletedDate, currentStreak, outcomes }`, kept in line with the instances by `syncRecurringStats` in the `dayLists` mixin (completed instance → completed; unfinished on a past day → missed when that day is opened; keyed by date so nothing is counted twice).
- `GoogleCalendarSettings.vue` — Connect / Reconnect (revoked) / Disconnect Google Calendar; shows the result of the OAuth redirect (`?google=connected|error&reason=`); renders `GoogleCalendarImportSettings.vue` (T-009) and `GoogleCalendarExportSettings.vue` (T-010) when connected.
- `DataSettings.vue` (T-035) — **Your data**: *Download backup* saves `portfolio-backup-<YYYY-MM-DD>.json` (Blob download). Logged in: backend `GET /export` (every list page, streaks, flashcard folders/sets/cards with SM-2 state, Google Calendar settings) + a `device` block; logged out: `account: null` + `device` only. `device.localStorage` is every localStorage key (values JSON-parsed when possible) except `token` and credential-like keys (`/token|secret|password|credential/i`). Shows "Preparing…" while building, an inline error with Retry on failure (no partial file), a summary ("Saved N days, N habits, N decks (N cards)") and "Last backup: …" (`backup:lastExportedAt`). Logic in `src/backup.js`; `format: 'portfolio-backup'`, `version: 1` for a future restore.
  **Restore (T-042):** *Restore from backup…* opens a `.json` file picker. The file is parsed and checked in the browser (`validateBackupFile`: "This isn't a Portfolio backup", "made by a newer version", a damaged path); logged in, the preview comes from `POST /import?dryRun=1` (counts, the differing days, the backup's account email with a warning when it isn't yours) with **Keep what's here** (default) / **Use the backup's** (asks to confirm), **Restore**, **Cancel**. Applying sends the backup without its `device` block plus `policy: { lists }`; then this device's copies of the restored days (and a replaced `backlog` / `recurring-tasks`) are dropped (`clearRestoredCaches`, never a copy with unsent edits) so the pages load the restored rows. The device part (`device.localStorage`) is restored in the browser with the same keep/replace choice; never `token` or anything `isExcludedKey` matches, never `study-review-queue` / `study-offline-decks`; signed in, the device copies of server data (day caches, `backlog`, `recurring-tasks`, `streaks`) are skipped. A restored `siteColors` is applied at once. Specs: `e2e/data-restore.spec.js`, `e2e/backup-unit.spec.js`.

---

### About Me (`/about-me`)

**File:** `src/views/AboutMe.vue`

Personal portfolio showcase page.

**Key components:**
- `FullPage.vue` — Full-viewport-height scroll container with section navigation
- `ProfilePicture.vue` — Hero image/intro
- `SideScrolling.vue` — Horizontally scrollable skills section
- `Projects.vue` — Featured project cards/carousel
- `Experience.vue` — Work experience timeline
- `ConnectWithMe.vue` — Social/contact links

Static content — no API calls. All data is hardcoded in components.

---

### Study (`/study`, `/study/folder/:id`)

**Files:** `src/views/Study.vue`, `src/router/studyRoutes.js`

Home page for the ANKI-style flashcard system. Shows folders and sets in a responsive grid. When a `folderId` prop is present (route `/study/folder/:id`), drills into that folder's sets.

**Key components:**
- `FolderCard.vue` — Clickable folder tile with color bar and context-menu (edit/delete)
- `SetCard.vue` — Clickable set tile showing card count, due badge, new badge; context-menu (edit/delete)
- `FolderModal.vue` — Create/edit folder (name + color)
- Set editing is `src/views/SetEditor.vue` (route `/study/set/:id`); its Options tab has **Show first: Default / Term / Definition** (T-017)

**Data flow:**
- On mount: shows `localStorage('study-data')` immediately, then fetches from backend if authenticated (GET all sets, then GET each set in parallel for full card + SM-2 data)
- Unauthenticated or backend error: falls back to localStorage. Default demo data shown when localStorage is empty.
- Folders have no backend; stored in localStorage only. `folderId` is serialized into each set's backend `description` field as JSON.
- "ANKI All" button counts all due cards across the visible scope; launches a session with only due cards (`buildSession(sets, 'due')`)
- Clicking a set starts a full study session — due + new cards up to `newPerDay` (`buildSession([set], 'study')`)
- Before navigating, populates `studySession.js` singleton with `cards` and an async `onRate(cardId, setId, rating)` callback
- `onRate` (authenticated, T-019): writes the review to the persistent queue (`queueReview` in `src/studyOffline/reviewSync.js`) with its time, updates the kept offline copy with local SM-2, and sends the queue (`POST /flashcards/reviews`; falls back to `POST /cards/:id/review` per card on a 404/503 `migration_required`). The session never waits for the network.
- `onRate` (unauthenticated): applies local SM-2 via `reviewCard()` from `anki.js`
- **Offline study (T-019):** the queue is sent right away, on `online`, at app start (`startReviewSync()` in `main.js`), on study pages, when the tab becomes visible and on a 5 s → 60 s back-off; entries leave it only when the server accepts them (applied/duplicate) or can never apply them (skipped: card deleted; rejected: > 30 days old). Each has a client UUID, so retries are idempotent. Deck menu → **Keep offline** stores the deck in IndexedDB (`src/studyOffline/offlineDecks.js`); without a connection, `startSetStudy` / ANKI All use the kept copy. Kept decks are re-downloaded after the queue is sent. `StudySyncStatus.vue` shows Offline / N reviews waiting / Syncing / All reviews synced (Study top bar, session header and summary).
- Set CRUD: create → POST set + batch POST cards; update → PUT set + diff cards (delete removed, PUT existing, POST new); delete → DELETE set (backend cascades to cards)

**ANKI algorithm:** `src/anki.js` — SM-2 (easeFactor, interval, repetitions, nextReview). Ratings: 0=Again, 1=Hard, 2=Good, 3=Easy. Backend SM-2 is authoritative when authenticated (frontend grades map to backend 0-5 scale via `[1,3,4,5]`).

---

### Car audio (T-018, deck editor `/study/set/:id`)

`PrepareCarAudio.vue` (in `SetEditor.vue`, saved backend decks only, signed in) shows how many card-side clips are ready / outdated / missing for the chosen voice and a **Prepare car audio** button. `src/tts/prepareCarAudio.js` gets `GET /card-audio/sets/:id`, plans with `clipPlan.planClips` (clip current = clip `content_hash` equals the card's), renders only missing/outdated sides with Kokoro (`kokoroRenderer.js`: `kokoro-js@1.2.1` browser build imported from jsdelivr at runtime (not an npm dependency: its Node-only `onnxruntime-node` install fails on Vercel), fp32, WebGPU else WASM, model ~310 MB from Hugging Face, cached by the browser), encodes to Ogg Opus 32 kbps with the browser's WebCodecs `AudioEncoder` + our muxer (`oggOpus.js`), uploads each clip as it is done. Progress, a time estimate (T-015 real-time factors first, then measured), Cancel. Text is cleaned first (`textCleanup.cleanForSpeech`: markdown/HTML, symbols, whitespace); sides over 500 characters are skipped with a warning. Test seam: `window.__carAudioRenderer = { device, render(text, voice) → { samples, sampleRate } }` replaces Kokoro. Shared clips for T-020 are static files in `public/car-audio/` (see `manifest.json`; regenerate with `node scripts/render-car-audio.mjs --cache-dir <kokoro cache>`).

---

### Study Session (`/study/session`)

**File:** `src/views/StudySession.vue`

Active flashcard review session.

**Key components:**
- `FlashcardDisplay.vue` — 3-D CSS flip card; click front to reveal back, emits `flip` once per card. Shows `card.front` first; optional `card.frontLabel` / `backLabel` (default Front/Back)
- Side shown first (T-017): `src/studySides.js` → `orientCard(card, settings)` swaps term/definition when the card's deck says `promptSide: 'definition'`. Without a deck setting it follows the global "Start with side" (`studySettings.startWith`). Both `StudySession` and `MediaStudy` use it, per card, so mixed sessions are right too

**Flow:**
1. Reads cards from `studySession.js` singleton; redirects to `/study` if empty
2. Shows one card at a time with a progress bar
3. After flip: four rating buttons appear (Again / Hard / Good / Easy), each color-coded
4. On rating: calls `session.onRate` to persist ANKI state, advances to next card
5. When all cards done: summary screen with per-rating counts and "Back to Study" button

---

### Project Detail (`/projects/:slug`)

**File:** `src/views/ProjectDetail.vue`

Detailed view for a specific portfolio project (e.g., GPU K-Means clustering). Content is hardcoded per slug in the component. No API calls.

---

## Layout (page scrolling, T-040)

- **One scroll container.** The routed page's root gets `.app-content` from the `<router-view>` in `SideBar.vue`. It is the app's only scroll container: `box-sizing: border-box; height: calc(100dvh - var(--app-topbar-height)); overflow-y: auto; overflow-x: hidden`. On phones it starts below the 52 px top bar (`margin-top`), so sticky headers (`top: 0`) and `scrollIntoView` stop under the bar; on desktop the sidebar is its `padding-left`. The document (html/body) never scrolls and doesn't hide overflow (no global `overflow: hidden`).
- **Pages don't size themselves to the screen.** No `100vh` / `min-height: 100vh` and no `height`, `overflow` or margins on a page root: the shell does it. A full-height child uses `min-height: 100%` (e.g. `.stats-container`). A flex-column root can let one child scroll (`flex: 1; overflow-y: auto`, e.g. SetEditor's card list).
- **Fixed-height pages** (exactly one screen, their own panels scroll): route `meta: { fixedHeight: true }` → `.app-content--fixed` (`overflow: hidden`). Dashboard, Board (`calc(100vh - 10vh - topbar)` panels) and About Me (`FullPage.vue`: wheel-driven sections on desktop, snap scrolling on phones).
- The mobile menu's lock (`.scroll-locked`, `inert`) applies to this container, so it works on every page.
- Spec: `e2e/page-scroll.spec.js` (every route, desktop + phone, long data from `e2e/support/long-pages.js`): no document scroll, the shell is one screen, nothing cut off (`checkFitsMobile` `cut-off`), and the page's last element can be scrolled fully into view.

---

## Notable Utilities

**`src/date.js`:**
- `getTodayDate()` → `YYYY-MM-DD`
- `incrementDate(str)` / `decrementDate(str)` → shift by 1 day
- `normalizeDate(datetimeStr)` → MySQL DATETIME → `YYYY-MM-DD`
- `addDays`, `addMonths`, `startOfWeek` (Monday), `weekDates`, `monthGridDates` (42 days), `describeDate`, `timeToMinutes` ('9:30am' / '9:30 AM') — UTC-safe

**Pomodoro PiP:**  
Uses `DocumentPictureInPicture` browser API to float the timer in its own window. State synced via `BroadcastChannel` across tabs.

**Sidebar (T-005):**  
`src/components/SidebarComponents/SideBar.vue` — Desktop: hamburger toggle, 52 px icon rail when collapsed, 160–400 px when open with a drag/keyboard resizer (double-click resets to 180), saved in `sidebar:desktop`. Mobile: 52 px top bar with a menu button; the menu overlays the page, starts closed and closes on navigation, backdrop tap or Escape. While it is open the page (the router-view root) is `inert` and gets `.scroll-locked`, so it can't be focused, tapped or scrolled (T-025). Sets the CSS variable `--app-topbar-height` (52px on mobile, else 0). How pages scroll: see Layout. Theme variables come from `src/views/cssViews/globals.css` (imported in `main.js`).

**Command menu (T-053):**  
`GeneralComponents/CommandMenu.vue` (mounted in `App.vue`): Ctrl/Cmd+K on any page, or the search button at the right of the phone's top bar. Type a task ("Dentist tomorrow 3pm", `src/commandParse.js` + `parseQuickAdd`) and press Enter to add it to that day (`addTaskToDay` in `src/commandMenu.js`: the open Dashboard/Board day's own lists via `src/openDayPages.js`, else `appendItemToDay`), or go to a page, a dashboard view (`/?view=day|week|month`, `/?date=YYYY-MM-DD|today`, applied by `Dashboard.vue` and then removed from the URL) or a new recurring rule (`/settings?new=recurring`). See `UI.md`. Spec: `e2e/command-menu.spec.js`.

**`src/anki.js`:**
- `RATINGS` — `[{ value, label, color }]` for Again/Hard/Good/Easy
- `initAnki()` — default SM-2 state for a new card
- `reviewCard(ankiState, rating)` → updated state with new `easeFactor`, `interval`, `repetitions`, `nextReview`
- `isDue(card)` / `isNew(card)` — card state predicates
- `getDueCount(cards)` — count of due cards in an array
- `buildSession(sets, mode)` — returns shuffled flat card array; `mode='due'` (ANKI All) or `mode='study'` (due + new up to `newPerDay`)

**`src/studySession.js`:**  
Singleton that bridges `Study.vue` → `StudySession.vue`. `Study.vue` sets `session.cards`, `session.title`, and `session.onRate` before navigating; `StudySession.vue` reads and calls them.

**`src/components/UI.md`:**  
Quick-reference for every reusable component — props, emits, and usage snippets.

---

## Tests

- `npm run test:e2e` — Playwright UI tests in `e2e/*.spec.js`, run in the installed **Microsoft Edge** for two projects: `desktop` (1366×850) and `mobile` (Pixel 7). Some tests are desktop- or mobile-only (skipped on the other).
- The backend is **faked in the browser** by `e2e/support/mock-api.js` (seed lists with `mockApi.setLists(date, lists, parentPage, timestamp?)`, inspect `mockApi.calls()`/`requests`, `mockApi.on()` for custom endpoints, `mockApi.listFailures = { createList: 500 | 'network', getList: … }` for failing list calls, `mockApi.connectGoogle()`), so tests never need the real API or database. Like the backend, it stores the timestamp a `createList` sends (unchanged lists keep theirs) and returns it from `getList` (default epoch 0).
- Fixtures (`e2e/support/fixtures.js`): `mockApi`, `login(opts)`, `ymd(date)`.
- The dev server is reused on :8080 or started; set `E2E_PORT` to use another port (required in git worktrees so they don't test another checkout's server).
- Time: use `page.clock.install({ time })` when the code under test debounces with lodash (`setFixedTime` freezes `Date.now`, so `debounce` never fires); `setFixedTime` is fine otherwise.
- Car audio (T-018): `e2e/car-audio.spec.js` (stubbed renderer, real Opus encoding; fakes in `e2e/support/mock-card-audio.js`, installed with `installCardAudioMock(mockApi)`), `e2e/car-audio-unit.spec.js` (Node-only unit tests of `src/tts/*`, desktop project only).
- Mobile layout: `expectFitsMobile(page, { name, allow, allowSmallTargets, allowSmallText })` from `e2e/support/mobile-layout.js` (page width, cut-off content, 40 px tap targets, 12 px text, screenshot to `test-results/mobile/`). Use it in mobile specs; see `e2e/README.md`.
- Every fix/feature comes with tests. **Agents: never run the full e2e suite** (`npm run test:e2e` or `npm run check`). Run only the spec files relevant to your change (`npx playwright test e2e/<file>.spec.js --workers=1`, set `E2E_PORT` in a worktree), one run at a time, no ad-hoc browser scripts: the user wants few browsers open. Details: `e2e/README.md`.
- **Before committing**: `npm run lint`, `npm run build`, then the relevant specs. (`npm run check` runs lint + build + the full suite; agents don't use it.)
- `npm run lint` runs ESLint directly (the Vue CLI lint plugin isn't installed) with `--max-warnings 0`; it is at **0 errors and must stay there**. Config: `.eslintrc.js` (moved out of `package.json` in T-038 so exceptions carry their reason; the only one is `multi-word-component-names` for the `<script setup>` `Button.vue`, until T-037 replaces it). Give new components a multi-word `name`.
- `npm audit` lists dev-only findings in the Vue CLI dev server and `glob`. The production dependencies (`npm audit --omit=dev`) are clean. `overrides` in `package.json` pin patched versions of some build-tool dependencies.
- `e2e/android-app.spec.js` (T-023) emulates the Android shell in Edge: `window.androidBridge` + Capacitor's own `native-bridge.js` + a fake native side (`emulateAndroid(page, mockApi)` → `calls(plugin, method)`, `fire('App.appUrlOpen', data)`). It also has Node-only tests of the build scripts (OTA bundle, zip, Android patch, native fingerprint).
- `npm run ci` (T-023) is the local CI: tests, build + OTA bundle check, native guard, APK when native changed, adb install. See README → Android app.

