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
