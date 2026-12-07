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
