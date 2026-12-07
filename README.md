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

## Android app (T-023)

The same Vue app ships as an Android app with [Capacitor](https://capacitorjs.com/) (app id `com.phillipring.portfolio`).
Web changes reach installed apps over the air; only native changes need a new APK.

```
src/ (Vue) ──npm run build──► dist/ ──cap sync──► android/ ──gradlew──► APK (native shell + built-in web bundle)
                                └─► dist/ota/manifest.json + <version>.zip ──Vercel deploy──► OTA for installed apps
```

### Requirements

- **Node >= 24** for the Capacitor CLI (`engines` is 26.x; the web build and tests also run on 22). With an older
  system Node, put a newer one first on `PATH` or set `CAP_NODE=<path to node.exe>` for `npm run ci` / `android:dev`.
- **JDK 21** (`JAVA_HOME`) and the **Android SDK** (`ANDROID_HOME`, with `platform-tools` and accepted licenses; the
  first Gradle build downloads the android-37 platform and the build-tools it needs). Keep the SDK on D:: `powershell -ExecutionPolicy Bypass -File scripts\setup-android-sdk.ps1` installs it
  into `D:\Dev\tools\android-sdk` without Android Studio (asks you to accept the SDK licenses) and keeps Gradle's
  cache in `D:\Dev\.gradle`. Android Studio works too (`npm run android:open`).

### Commands

| Command | What |
|---|---|
| `npm run android:add` | One time: `cap add android`, apply this app's patches (`scripts/android-patch.js`), record the native fingerprint |
| `npm run android:sync` | Build the web app and copy it + plugins into `android/` (`scripts/cap-sync.js`; `dist/ota/` stays out of the APK) |
| `npm run android:open` | Open `android/` in Android Studio |
| `npm run android:run` | Sync and run on a connected phone / emulator |
| `npm run android:dev` | Live reload on the phone: the app loads `http://<PC LAN IP>:8080`; start the backend too (`npm run dev` there). Phone and PC on the same Wi-Fi |
| `npm run ci` | Local CI (below) |
| `npm run native:bump` | After any native change: versionCode + 1, record the fingerprint, commit `native-version.json` |

### Login in the app

Google refuses OAuth inside an app's WebView, so login opens in the system browser (Chrome Custom Tab) and comes back
through the deep link `com.phillipring.portfolio://auth?code=...` (`src/native.js`, backend `routes/auth.js`).
The code only works with the PKCE verifier the app kept, so another app catching the link can't use it.
**If the Shift blocker blocks Chrome, login in the app is blocked too**; the fallback is native Google Sign-In (follow-up).

### Over-the-air updates

- `npm run build` (what Vercel runs) also writes `dist/ota/manifest.json` and `dist/ota/<version>.zip`
  (`scripts/ota-bundle.js`; no source maps, index.html at the zip root, SHA-256 checksum).
- The app's `@capgo/capacitor-updater` asks the backend (`POST /api/app/update`, `capacitor.config.json`) on start and
  when it comes back to the foreground; it downloads in the background and switches on the next launch/background.
  Capgo's cloud is not used (`statsUrl` empty, channel endpoint on our backend): no account, no API key.
- `notifyAppReady()` runs after the app mounts (`src/main.js`). A bundle that never gets there is rolled back after
  10 s (`appReadyTimeout`).
- **Native compatibility:** `native-version.json` holds the native `versionCode`/`versionName` (read by
  `android/app/build.gradle`). Each bundle records `minNativeVersionCode`; the backend only offers it to apps whose
  native versionCode is at least that. `npm run native:check` (part of `npm run ci`) fails when `android/`,
  `capacitor.config.json` or a `@capacitor/*` / `@capgo/*` version changed without `npm run native:bump`.
- Publishing = deploying the frontend to production (merge to `main`). Previews also build bundles, but the app only
  reads production's manifest.

### Local CI (`npm run ci`)

1. Playwright suite (`--skip-e2e` to skip)
2. `npm run build` + OTA bundle check (reads the zip back, checks checksum and layout)
3. Native guard (`native-version.json` fingerprint)
4. APK when the native layer changed since the last APK this script built, or with `--native`: `cap sync android` (without `dist/ota/`) +
   `gradlew assembleDebug` (`assembleRelease` when `android/keystore.properties` exists)
5. `adb install -r` + launch when `adb devices` lists a phone (USB, or Wireless debugging + `adb connect`); `--no-install` to skip

Missing Node 24+/JDK/SDK only skips the native steps.

### Release signing

Create one release keystore, back it up outside the repo, and point `android/keystore.properties` at it (never
committed; `android/.gitignore`):

```
storeFile=D:/Dev/secrets/portfolio-release.jks
storePassword=...
keyAlias=portfolio
keyPassword=...
```

```
keytool -genkeypair -v -keystore D:/Dev/secrets/portfolio-release.jks -alias portfolio -keyalg RSA -keysize 4096 -validity 10000
```

Losing it means installed apps can't be updated without uninstalling first. Debug builds use the per-machine debug key.
