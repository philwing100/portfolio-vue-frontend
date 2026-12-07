# vuewebsite3

## Project setup
```
npm install
```

### Compiles and hot-reloads for development
```
npm run serve
```

### Compiles and minifies for production
```
npm run build
```

### Lints and fixes files
```
npm run lint
```

### Customize configuration
See [Configuration Reference](https://cli.vuejs.org/config/).

## Google Calendar events on the dashboard (T-009)

Connected users see their Google Calendar events (read-only) in the day, week and month views.

- `src/googleCalendarEvents.js`: API client for `/api/google-calendar/import/*`, the browser cache
  (`localStorage` keys `gcal-events:<YYYY-MM-DD>`, one per local day, painted before the network answers
  and dropped on disconnect, logout and when the status says Google isn't connected), and the refresh
  rules (dashboard open / visible range change, tab visible again after > 5 min, every 10 min while the
  dashboard is open, one retry 30 s after a `stale` answer; identical requests are shared, and the same
  range isn't asked again within 30 s). The day view fetches its whole week.
  `googleEventsMixin` gives `Dashboard.vue` a `googleItems` object (date -> items).
- `src/components/CalendarComponents/googleCalendarItems.js`: places events on the browser's local days
  (all-day and >= 24 h events go to the all-day row, events crossing midnight are split) in the same
  item shape as `calendarItems.js`, so tasks and Google events share the overlap lanes.
- Views: `WeekCalendar.vue` / `MonthCalendar.vue` take `googleItems` (date -> items), `DailyCalendar.vue`
  takes the day's array (`googleItems` prop): an all-day strip plus a Google column next to the list
  columns. Google items are links (`htmlLink`, new tab), not draggable, tinted in the Google colour with a
  small "G" mark (hollow dot in the month view).
- Settings: `GoogleCalendarImportSettings.vue` (show toggle, calendar checklist, last synced, Sync now,
  last error). The calendar the app creates for exported tasks (T-010, `settings.export.calendarId`) isn't offered.
- Tests: `e2e/gcal-import.spec.js` with the fake import endpoints in `e2e/support/mock-gcal-import.js`
  (`gcal` fixture). Run with `E2E_PORT=8081 npx playwright test e2e/gcal-import.spec.js` when 8080 is taken.

## Google Calendar export (T-010)

Scheduled dashboard tasks can be mirrored to a "Portfolio tasks" calendar in the user's Google
account (Settings → Google Calendar → "Add my scheduled tasks to Google Calendar"). The backend
does the syncing (`routes/googleCalendarExport.js` there); the frontend only:

- gives every dashboard item a stable `itemId` (`src/itemIds.js`): new items, split items (the part
  keeping the original text keeps the id), merged items, recurring instances (`src/recurring.js`),
  and a backfill of older items when a day is shown (`Dashboard.vue` `dailyLists` watcher);
- tells the backend which days were saved (`POST /google-calendar/export/sync`, debounced 5 s and
  batched, with the browser's IANA time zone) and pulls Google-side edits when the dashboard opens
  and every 10 minutes (`createExportSync` in `src/googleCalendarExport.js`);
- reloads the days a pull changed (`reloadChangedDays`), skipping a day whose own save is still
  pending (that save wins and is pushed next);
- shows the settings (`GoogleCalendarExportSettings.vue`).

Nothing is called when logged out, not connected or with the export turned off. UI tests:
`e2e/gcal-export.spec.js` with the fake endpoints in `e2e/support/mock-gcal-export.js`.
