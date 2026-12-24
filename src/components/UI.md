# UI Component Reference

All reusable components live under `src/components/`. Use CSS custom properties `var(--primaryColor)`, `var(--secondaryColor)`, and `var(--accentColor)` for consistent theming.

---

## Icons (T-041)

Font Awesome 6 **SVG icons only**, from the bundled npm packages (`@fortawesome/fontawesome-svg-core`,
`free-solid-svg-icons`, `free-brands-svg-icons`, `vue-fontawesome`). No Font Awesome stylesheet,
webfont or CDN: the app must work offline and in the Capacitor build. `<i class="fa …">` renders
nothing here, and `e2e/icons.spec.js` fails if one is added to `src/`.

- Every icon is registered once in `src/icons.js` (`library.add(...)`); `main.js` registers
  `<font-awesome-icon>` globally. Components don't import icons or call `library.add` themselves.
- New icon: import it in `src/icons.js`, add it to `library.add`, then
  ```html
  <font-awesome-icon icon="trash" />                  <!-- solid -->
  <font-awesome-icon :icon="['fab', 'github']" />     <!-- brands -->
  ```
- Icons are decorative: `<font-awesome-icon>` renders `aria-hidden="true"` by default. The control
  around it carries the name.
- **Icon-only buttons** need both `aria-label` (screen readers) and `title` (tooltip), e.g.
  `<button aria-label="Delete task" title="Delete task"><font-awesome-icon icon="trash" /></button>`.
  An icon next to visible text needs neither.

## Accessibility rules of thumb (T-041)

- Clickable things are `<button>`, `<a>` or `<router-link>`, not `<div @click>`, so Tab, Enter and
  Space work. If a whole tile is clickable and also holds a menu button, keep the tile's `@click`
  for the mouse and make its title a `<button>` (see `SetCard.vue`, `FolderCard.vue`); don't put
  `role="button"` on the tile (a button inside a button is invalid).
- Form fields need a name: a `<label for>` (`TextField`, `IntInput` do this), or `aria-label`
  (`DateInput` / `TimeInput` take `aria-label="…"`, default "Date" / "Time").
- Focus ring: a plain `outline` on `:focus-visible` until T-037's focus token lands.
- `e2e/a11y.spec.js` runs axe-core on every page (`e2e/README.md` → Accessibility check).

---

## GeneralComponents

### `BaseButton.vue` (T-037)
The one button. Use it for every action button instead of writing button CSS; `Button.vue` and the
per-file `.modal-btn` / `.rt-button` / `.gcal-button` / `.backlog-btn` classes are gone.
```html
<BaseButton variant="primary" @click="save">Save</BaseButton>
<BaseButton variant="secondary" size="sm" data-testid="row-edit" @click="edit">Edit</BaseButton>
<BaseButton variant="danger" :loading="deleting" @click="remove">Delete</BaseButton>
<BaseButton variant="primary" type="submit">Add</BaseButton>
```
- **Props:** `variant` (`primary` | `secondary` (default) | `danger` | `ghost`), `size` (`sm` | `md` (default)),
  `type` (default `button`, so it never submits a form by accident), `disabled`, `loading` (disables it,
  shows a spinner, sets `aria-busy`)
- **Looks:** primary = the theme accent inverted (readable with any `siteColors`); secondary =
  `--secondaryColor` with a faint accent border; danger = `--color-danger`; ghost = transparent.
  Radius `--radius-md`; a `--color-focus` ring on `:focus-visible`; at least `--tap-target-min` tall on
  touch screens (`pointer: coarse`).
- Renders a native `<button>`; attributes (`data-testid`, `aria-*`, `class`) and listeners pass through.
  Icon-only buttons need an `aria-label`. Adjust size/position from the parent with a scoped class
  (`.parent .my-btn { … }`), not colours.
- A link that must look like a button can't use it: copy the primary look with tokens (see
  `TestingSettings.vue` `.testing-open`).

---

### `TextField.vue`
Single-line text input with optional label and character counter.
```html
<TextField v-model="text" label="Name" :maxLength="60" />
```
- **Props:** `modelValue` (String), `label` (String), `maxLength` (Number|null), `placeholder` (String),
  `ariaLabel` (String: the input's accessible name when there is no `label`)
- **Emits:** `update:modelValue`

---

### `IntInput.vue`
Number input clamped to min/max.
```html
<IntInput v-model="count" label="Amount" :min="1" :max="100" />
```
- **Props:** `modelValue` (Number, required), `min` (default 0), `max` (default 100), `label` (String)
- **Emits:** `update:modelValue`

---

### `Dropdown.vue`
Single-select dropdown. Use `labelKey`/`valueKey` for object arrays.
```html
<Dropdown v-model="selected" :options="['A','B','C']" />
<Dropdown v-model="val" :options="items" labelKey="name" valueKey="id" />
```
- **Props:** `options` (Array, required), `modelValue`, `labelKey` (String), `valueKey` (String),
  `ariaLabel` (String, optional: the button reads "<ariaLabel>, <value>" and names the list)
- **Emits:** `update:modelValue`, `selected` (full option object)
- **Keyboard (T-077, WAI-ARIA listbox):** the button has `aria-haspopup="listbox"` / `aria-expanded` /
  `aria-controls`; ↓/↑/Enter/Space open the list (`role="listbox"`, focused, active option via
  `aria-activedescendant`, options `role="option"` + `aria-selected`). ↑/↓/Home/End/PageUp/PageDown move,
  typing jumps to a matching label, Enter/Space choose, Escape closes (stops propagation, so a dialog
  around it stays open), Tab keeps the highlighted option and moves on. Focus returns to the button.

---

### `Tabs.vue`
Tab container — renders the named slot matching the active tab.
```html
<Tabs :tabs="[{ label: 'A', slotName: 'a' }, { label: 'B', slotName: 'b' }]">
  <template #a>Content A</template>
  <template #b>Content B</template>
</Tabs>
```
- **Props:** `tabs` (Array `[{ label, slotName? }]`, required), `initial` (Number, default 0)
- WAI-ARIA tabs: `role="tab"`/`tabpanel`; Tab reaches the selected tab, ←/→/Home/End switch tabs.
- **Note:** `slotName` falls back to `label` — avoid spaces in `label` if `slotName` is omitted.

---

### `GenericModal.vue`
The one modal shell (T-037). Three slots (`header`, `body`, `footer`; the footer bar only renders when
filled) and a 40 px ghost close button (`aria-label="Close"`, `data-testid="modal-close"`).
```html
<GenericModal :isOpen="show" @close="show = false">
  <template #header><span class="modal-title">Title</span></template>
  <template #body>Content</template>
  <template #footer>
    <BaseButton variant="secondary" @click="show = false">Cancel</BaseButton>
    <BaseButton variant="primary" @click="save">Save</BaseButton>
  </template>
</GenericModal>
```
- **Props:** `isOpen` (Boolean), `persistent` (Boolean: a backdrop click doesn't close it, for forms
  such as `HabitModal`; Escape and × still do), `label` (accessible name when there is no
  header slot), `placement` (`'center'` (default) | `'sheet'`, T-055: on phones ≤ 768 px the dialog is
  docked to the bottom, full width, top corners rounded, `max-height: 90dvh`, with a grab bar and a
  44 px ×; its footer stays above the on-screen keyboard (`visualViewport`) and the safe area. Desktop
  shows the normal centred dialog), `initialFocus` (CSS selector of the element to focus on open,
  e.g. `".my-field input"`; default: the first focusable element, the ×)
- **Emits:** `close` (×, Escape, or a backdrop click that started on the backdrop)
- **Behaviour:** `role="dialog"`, `aria-modal="true"`, named by the header slot (`aria-labelledby`).
  On open focus moves to the first focusable element in the dialog (else the dialog); Tab and
  Shift+Tab wrap inside; on close focus returns to the element that opened it. Only the newest dialog
  reacts to Escape, and the event stops there (toasts and the sidebar don't also react).
  Escape closes even if a widget inside called `preventDefault` (the `vue-color` pickers do on every key);
  a widget that needs Escape for itself must `stopPropagation`.
  Header and footer stay in place and only the body scrolls, so a tall form keeps its buttons in view
  (T-030).
- Elements under an `inert` ancestor are skipped by the Tab trap (e.g. a collapsed
  `DownwardExpandContent`).
- The keyboard/focus part is `src/dialog.js` (`createDialog({ onEscape })` → `open(el)`, `onKeydown`,
  `close()`); the calendar `Drawer.vue` uses it directly for its side sheet. Build any new overlay on
  `GenericModal` or `createDialog`.
- Covered by `e2e/ui-consistency.spec.js`.

---

### `DownwardExpandContent.vue`
Collapsible section with animated arrow toggle.
```html
<DownwardExpandContent label="Advanced" :initiallyExpanded="false">
  Hidden content here
</DownwardExpandContent>
```
- **Props:** `label` (String; required unless `#header` is used), `initiallyExpanded` (Boolean, default false),
  `expanded` (Boolean, default null: with `v-model:expanded` the parent owns the open state), `unbounded`
  (no 31.25rem height cap when open, for long lists), `stickyHeader` (the header row sticks to the top of the
  scrolling container while the section is in view)
- **Slots (T-068):** default (the content), `#header="{ expanded }"` (replaces the label inside the toggle
  button: keep it non-interactive), `#aside="{ expanded }"` (beside the button, for its own buttons, e.g. Edit).
  The backlog's week sections use all of them:
  ```html
  <DownwardExpandContent v-model:expanded="open" :unbounded="true" :stickyHeader="true">
    <template #header>This week <span>28 Dec – 3 Jan</span></template>
    <template #aside><BaseButton variant="ghost" size="sm">Edit</BaseButton></template>
    …rows…
  </DownwardExpandContent>
  ```
- The header is a `<button>` with `aria-expanded` (at least `--tap-target-min` tall); collapsed content
  is `inert`, so Tab skips it. Expanded content isn't clipped (a time picker inside can open). Used by
  `TaskSheet` ("More details").

---

### `BooleanSlider.vue`
On/off switch: a `<button role="switch">` with `aria-checked` (Space / Enter, or Left / Right). 44 px tall
on phones. Used by HabitModal ("Every day").
```html
<BooleanSlider v-model="isOn" label="Enable" />
<BooleanSlider v-model="isOn" label="" aria-label="Every day" />
```
- **Props:** `modelValue` (Boolean, default false), `label` (String, shown when not empty),
  `ariaLabel` (String: the accessible name when there is no visible label)
- **Emits:** `update:modelValue`

---

### `DaysOfTheWeek.vue`
Bitmask day-of-week selector (Mon–Sun = bits 0–6). Each day is a `<button>` with the full day name as
its accessible name and `aria-pressed`; `disabled` disables all seven. 44 px circles on phones; an
unselected day is an outline, a selected one filled.
```html
<DaysOfTheWeek v-model="daysBitmask" :disabled="false" />
```
- **Props:** `modelValue` (Number bitmask, default 0), `disabled` (Boolean)
- **Emits:** `update:modelValue`

---

### `ToastHost.vue` + `src/toast.js` (T-034)
App-wide toasts at the bottom centre ("Task deleted · Undo"). `ToastHost` is mounted once in `App.vue`;
anything shows a toast through the store:
```js
import { showToast, dismissToast } from '@/toast.js';
const id = showToast({
  message: 'Task deleted',
  actionLabel: 'Undo',          // optional: one action button
  onAction: () => restore(),    // runs once, then the toast closes
  onClose: (reason) => {},      // optional: 'action' | 'timeout' | 'dismiss' | 'replaced'
  timeoutMs: 6000,              // default; 0 = stays until dismissed
});
dismissToast(id);               // e.g. when the undo stops making sense (day changed, page left)
```
- At most 3 toasts; a new one replaces the oldest. In memory only (gone after a reload).
- Accessible: one `role="status"` / `aria-live="polite"` region; the action and × buttons are real
  buttons (Tab reaches them); Escape closes the newest toast; hovering or focusing a toast pauses
  its timer; Ctrl/Cmd+Z runs the newest toast's action unless focus is in a text field (only an
  action labelled **Undo**, T-053: the command menu's "View" isn't run by it).
- Theme colours (`--secondaryColor` background, `--accentColor` text). On phones it spans the width
  above the bottom safe area with 44 px buttons; around the toasts taps go through to the page.
- Also exported: `dismissNewestToast`, `triggerToastAction`, `pauseToast`/`resumeToast`,
  `clearToasts`, `toastState`, and `createToastStore({ setTimeout, clearTimeout, now })` for tests
  (`e2e/toast-unit.spec.js`).
- Used for undoing deletes of tasks / lists (`ListElement.vue`) and recurring rules
  (`RecurringTasksSettings.vue`). Deletes that cascade on the backend (backlog tasks, decks,
  folders, habits) keep their confirm dialogs.

### `CommandMenu.vue` (T-053)
The Ctrl/Cmd+K command menu, mounted once in `App.vue` (no props). On phones it also renders the
search button at the right end of the 52 px top bar (`data-testid="command-menu-open"`; the
Dashboard's view switch sits left of it).
- Built on `GenericModal` (`placement="sheet"`: a full-width bottom sheet on phones, a 40rem panel
  near the top on desktop). Ctrl/Cmd+K toggles it from anywhere (also while typing in a field); it
  doesn't open while another `aria-modal` dialog is open. Escape / × close it, focus goes back.
- The input is a `role="combobox"` with `aria-activedescendant` over a `role="listbox"` of options
  grouped by `role="group"`; ↑/↓ wrap, Enter runs the highlighted option, hover + click work too.
- While typing, the first option is **Add task: <text>** with chips for the day and the time /
  duration: `parseTaskLine` (`src/commandParse.js`: today / tomorrow / weekday names, "next fri",
  plus `parseQuickAdd`). Enter makes the item with `newDayTask` and adds it with `addTaskToDay`
  (`src/commandMenu.js`): into the open page's lists if a Dashboard/Board has that day open
  (`src/openDayPages.js`, registered by the `dayLists` mixin), else `appendItemToDay`. Then a toast
  "Added '<task>' to Thu 10 Dec · View" (View opens `/?date=<day>&view=day`). If the day can't be
  loaded or saved, the menu stays open with an error and the text.
- The commands (`COMMANDS` in `src/commandMenu.js`): go to each page, Dashboard Today / Day / Week /
  Month view (`/?date=today` / `/?view=week`, read by `Dashboard.vue` and then removed from the
  URL), New recurring task (`/settings?new=recurring` opens the form in `RecurringTasksSettings`).
- Spec: `e2e/command-menu.spec.js`.

### `SyncStatus.vue`
The shared sync status pill (T-019 look; shared since T-039): rounded, theme colours, orange border for offline/waiting, green for synced, a spinning ↻ for syncing, an optional retry button. Hidden when `mode` is null. Full text in `aria-label` (`role="status"`, polite); on screens ≤ 36rem `shortMessage` shows instead. Wrapped by `StudySyncStatus` (flashcards) and `DaySyncStatus` (dashboard days); build new sync indicators on it.
```html
<SyncStatus :mode="mode" :message="msg" shortMessage="2" icon="⇡" testid="my-sync" :showRetry="mode === 'waiting'" retryLabel="Send now" @retry="send" />
```
- **Props:** `mode` (String|null, also `data-state` and the `sync-status--<mode>` class), `message`, `shortMessage`, `title` (default `message`), `icon` (plain glyph), `spin`, `testid` (the retry button gets `<testid>-retry`), `showRetry`, `retryLabel` (aria-label/title), `retryText` (visible text instead of ↻)
- **Emits:** `retry`

---

### `TestButton.vue`
Debug/test button with a label prop.
```html
<TestButton label="Test me" :onClick="fn" />
```
- **Props:** `label` (String), `onClick` (Function, required)

---

## KanbanComponents

### `TaskSheet.vue` (T-055)
The board's "Add task" sheet: `GenericModal placement="sheet"` (bottom sheet on phones, dialog on
desktop). Task (`TextField`, 500 chars, focused on open, Enter adds), Where (Day / Backlog), Day
(`DateInput`), Status (To do / In progress / Done), List (`Dropdown`, only for the board's own day
with more than one list), and **More details** (`DownwardExpandContent`: Description, Start
`TimeInput`, Estimate `MinuteInput`). The two switches use the `.view-switch` markup (`role="group"`,
`aria-pressed`). Footer: **Add another** (secondary: adds, clears Task, keeps the other choices and
shows "Added … · Undo" in the sheet) and **Add task** (primary, submit). Both disabled while Task is
blank, `loading` while saving. Closing with something typed asks "Discard this task?" (`ConfirmDialog`).
```html
<TaskSheet :isOpen="open" :boardDate="currentDate" :defaults="{ where: 'day', status: 'todo', date }"
  :lists="['Work', 'Home']" :save="addTask" @close="open = false" />
```
- **Props:** `isOpen`, `boardDate` (String, required: the board's day), `defaults` (`{ where, status, date }`
  the sheet opens with), `lists` (titles of the board day's visible lists), `save` (Function, required:
  `(task, { another }) => Promise<{ message, undo }>`; `task` = `{ text, where, date, status, listTitle,
  description, startTime, estimate }`. Throw an Error with `userMessage` to show it in the sheet: the
  sheet stays open with what was typed)
- **Emits:** `close`, `delete` (edit mode, T-057)
- `Board.vue` does the saving (`newDayTask` in `src/backlog.js`), the toast and the Undo.
- **Edit mode (T-056):** pass `task` = `{ kind: 'day' | 'backlog', id, text, description, listTitle, startTime,
  endTime, estimate, meta, repeats }` (status and day come from `defaults`). Header "Edit task", footer
  Cancel / Save, More details open, an End time (`TimeInput`; Start moves End, End or Estimate change
  each other), and a read-only line: `meta` (`metaLine` from `taskMeta.js`) and "Repeats <frequency>"
  for recurring instances. A day task has no Where; a backlog task has Task, Description and Where (Day
  shows only the Day picker: it is scheduled like "This week…"). `save` gets the values plus `kind`
  and `id`. Closing (×, Escape, backdrop) with unsaved changes asks "Discard changes?"; Cancel just closes.
- **Delete (T-057, edit mode):** a `BaseButton variant="danger"` at the left of the footer (a trash icon on
  phones) emits `delete` with `{ kind, id }`. `Board.vue` closes the sheet and deletes a day task at once
  with "Task deleted · Undo"; a backlog task still goes through its `ConfirmDialog`.

## Root-level Components

### `ContextMenu.vue`
Dropdown context menu attached to a trigger.
```html
<ContextMenu
  :items="[{ label: 'Edit' }, { label: 'Delete' }]"
  @select="handleSelect"
/>
```
- **Props:** `modelValue` (Boolean visibility), `items` (Array `[{ label, testid?, danger? }]`: `testid` →
  the item's `data-testid`, `danger` → red text, e.g. Delete)
- **Emits:** `update:modelValue`, `select` (item object)
- **Slots:** `trigger` (defaults to "⋯" button), default (extra items)
- **`label`:** accessible name + tooltip of the default "⋯" trigger (default `'More actions'`; e.g. `Actions for Spanish`). The trigger has `aria-haspopup`/`aria-expanded`; Escape inside the menu closes it.
- **Keyboard (T-057):** opened with Enter/Space, focus goes to the first item; ↑ ↓ (wrapping), Home and End move
  between items; Escape (on the trigger or in the menu) closes it and puts focus back on the trigger; picking an
  item puts focus on the trigger before `select` is emitted (so a dialog it opens returns focus there).
- **Placement (T-057):** it opens upwards when it would be cut off below by its scrolling parent or the screen
  (e.g. the last card of a board column).
- **Note:** Add `@click.stop` on the wrapper if inside a clickable parent.

---

## ListItems

### `DateInput.vue`
Calendar date picker (YYYY-MM-DD).
```html
<DateInput v-model="date" aria-label="Day" />
```
- **Props:** `modelValue` (String|null), `ariaLabel` (default "Date")
- **Emits:** `update:modelValue`
- Years 1930 to 10 years ahead (T-077; it used to stop at the current year).
- **Keyboard (T-077):** Enter/Space/↓ on the field open the calendar (`role="dialog"`, a `role="grid"` of
  `gridcell`s with one roving `tabindex="0"` day) and focus the selected day (else today, else the 1st).
  ←/→ a day, ↑/↓ a week, Home/End start/end of the week, PageUp/PageDown a month (Shift: a year),
  Enter/Space pick, Escape closes without picking (stops propagation, so a sheet around it stays
  open). Tab from the field into the calendar reaches ‹, the Year dropdown, › and the day; tabbing out
  of the picker closes it.

### `TimeInput.vue`
12-hour time picker (30-min slots). Supports min/max range.
```html
<TimeInput v-model="time" minTime="8:00am" maxTime="6:00pm" />
```
- **Props:** `modelValue` (String|null), `minTime`, `maxTime`
- **Emits:** `update:modelValue`

### `QuickAddTask.vue` (T-050, T-051)
The day list's quick-add field (pinned to the bottom of the list's scroll area). Enter adds and keeps
the field focused for the next task; empty text adds nothing (the button then focuses the field);
Escape clears it. Times and durations in the text (`parseQuickAdd` in `src/quickAddParse.js`:
"Gym 6pm 45m", "Standup 9:30-10", "Read for 1h") show as chips; "Keep as text" turns that off for the entry.
```html
<QuickAddTask ref="quickAdd" :shortcut="true" @add="({ text, startTime, endTime, minutes }) => …" />
```
- **Props:** `shortcut` (Boolean: show the `N` hint; the parent owns the key handler, see `ListElement.onQuickAddShortcut`)
- **Emits:** `add` with `{ text, startTime, endTime, minutes }` (times in `h:mmam`, null when not given)
- **Methods:** `focus()`
- A polite live region announces `Added "<text>"`. 44 px / 16 px text on phones.

### `MinuteInput.vue`
Duration input in minutes (1–1440).
```html
<MinuteInput v-model="duration" />
```
- **Props:** `modelValue` (String)
- **Emits:** `update:modelValue`

### `CheckboxOneWay.vue`
One-way checkbox (cannot uncheck once checked).
```html
<CheckBoxOneWay :checked="item.complete" @checkbox-toggled="onToggle" />
```
- **Props:** `checked` (Boolean), `label` (String, accessible name, default `'Done'`; the list passes `Done: <task>`)
- **Emits:** `checkbox-toggled`
- On phones (up to 768 px) the button is a 44 px target with the 28 px box drawn inside it (T-046).
- `role="checkbox"` + `aria-checked`; Enter/Space toggle it once (native button behaviour).

---

## HabitComponents

### `Habit.vue`
Habit card with animated progress bar, streak count, and goal tracking.
```html
<Habit :habit="habitObj" @edit="openModal" />
```
- **Props:** `habit` `{ id, title, color, currentStreak, highestStreak, goal, days, lastUpdated }`
- **Emits:** `edit`

### `HabitModal.vue`
Full create/edit/delete modal for a habit.
```html
<HabitModal :isOpen="show" :habit="selected" @update="save" @delete="del" @close="show=false" />
```
- **Props:** `isOpen`, `habit` (Object)
- **Emits:** `close`, `update`, `delete`

### `AddButton.vue`
Large circular "+" button.
```html
<AddButton @click="createNew" />
```
- **Emits:** `click`

---

## FlashcardComponents

### `FolderCard.vue`
Clickable folder tile with color bar and context menu.
```html
<FolderCard :folder="f" :setCount="3" @click="open" @edit="edit" @delete="del" />
```
- **Props:** `folder` `{ id, title, color }`, `setCount` (Number)
- **Emits:** `click`, `edit`, `delete`

### `SetCard.vue`
Clickable set tile showing card count, due badge, and new badge.
```html
<SetCard :set="s" :dueCount="5" @study="study" @edit="edit" @delete="del" />
```
- **Props:** `set` `{ id, title, cards[] }`, `dueCount` (Number), `kept` (Boolean: shows the "Offline" badge), `canKeepOffline` (Boolean: adds "Keep offline" / "Remove offline copy" to the menu)
- **Emits:** `study`, `edit`, `delete`, `toggle-offline` (the set)

### `StudySyncStatus.vue`
T-019 pill for the offline review queue: "Offline", "N reviews waiting to sync" (with a sync-now button), "Syncing N reviews…", "All reviews synced" (a few seconds). Hidden otherwise. Reads `syncState` from `src/studyOffline/reviewSync.js`; no props. Full text in `aria-label`; on narrow screens only the count shows. Renders `GeneralComponents/SyncStatus.vue`.
```html
<StudySyncStatus v-if="$store.state.isAuthenticated" />
```

### `FlashcardDisplay.vue`
3-D flip card. Clicking reveals the back face; emits `flip` once.  
Automatically resets when the `card` prop changes.
```html
<FlashcardDisplay :card="{ front: 'Q', back: 'A' }" @flip="showRatings = true" />
```
- **Props:** `card` `{ front, back }`
- **Emits:** `flip`

### `FolderModal.vue`
Create/edit folder modal (name + color picker).
```html
<FolderModal :isOpen="show" :folder="selected" @save="save" @delete="del" @close="show=false" />
```
- **Props:** `isOpen`, `folder` (Object|null — null = create mode)
- **Emits:** `save`, `delete`, `close`

---

## DashboardComponents

### `DaySyncStatus.vue`
T-039 pill for dashboard day saves (Dashboard and Board top rows): "Offline" / "Offline · not saved yet", "Saving…" (a save in flight for over ~1 s), "Not saved yet" with a **Retry** button (`retryNow()`: sends every unsent day and retries a failed day load). Hidden when everything is saved and when logged out. Reads `daySyncState` from `src/daySync.js`; no props. On phones it sits in the menu bar, between the menu button and the view switch. Renders `GeneralComponents/SyncStatus.vue` (`data-testid="day-sync-status"`).
```html
<DaySyncStatus />
```

### `DaySyncNotice.vue`
T-039 banner (fixed, bottom centre) shown when the backend copy of a day won over this device's unsent edits: "This day changed on another device; your offline edits were kept aside." **Use my version** puts the kept copy (`dashboard-list-conflict:<date>`) back and sends it; **Dismiss** hides the notice (the copy stays).
```html
<DaySyncNotice :currentDate="currentDate" />
```
- **Props:** `currentDate` (the page's open day; other days are named instead of "This day")

---

## SettingsComponents

### `ColorPicker.vue`
Chrome-style color picker wrapping `vue-color`.
```html
<ColorPicker v-model="hexColor" label="Primary" />
```
- **Props:** `modelValue` (String hex, default `'#68CCCA'`), `label` (String)
- **Emits:** `update:modelValue`

---

## StatsComponents

### `LifeCalendar.vue`
91×52 weekly grid visualization of a lifespan.
```html
<LifeCalendar startDate="1995-06-15" />
```
- **Props:** `startDate` (String YYYY-MM-DD, required)

---

## LearnComponents

### `Pomodoro.vue`
SVG ring timer with draggable duration, Work/Break modes, and PiP support.
No props — self-contained with `localStorage` state.

### `PiP.vue`
Minimal timer for the `DocumentPictureInPicture` floating window.
Communicates with `Pomodoro.vue` via `BroadcastChannel`.

---

## CalendarComponents

### `DailyCalendar.vue`
24-hour drag-to-resize event timeline.
```html
<DailyCalendar v-model:lists="lists" :date="dateStr" />
```
- **Props:** `lists` (Array, required), `date` (String YYYY-MM-DD, required)
- **Emits:** `update:lists`

### `EventCard.vue`
Popup editor for a single calendar event (also the quick-create card when an empty slot is clicked;
the click time counts the calendar's scroll and snaps down to the quarter hour, T-052).
- **Props:** `event`, `eventPosition`, `list`, `isNew` (a new task needs a title: Save/Enter show "Add a title")
- **Emits:** `close`, `save`, `update-list-color`
- Keys: Enter in the title saves, Ctrl/Cmd+Enter in the description saves, Escape closes (not while
  the settings drawer is open). `min(360px, container − 1rem)` wide.

---

## SidebarComponents

### `SideBar.vue`
Navigation sidebar; also renders the app's `<router-view>` with the matching left/top padding.
Routes come from a hardcoded list.
- **Toggle:** a real `<button>` (hamburger ↔ X, `aria-expanded`, 44×44 px).
- **Desktop (> 768px):** expanded (default 180px) or collapsed to a 52px rail that keeps the toggle.
  Drag the right edge (or focus it and use ←/→) to resize between 160–400px; double-click resets.
  Open state and width persist in `localStorage('sidebar:desktop')` (`{ open, width }`).
- **Mobile (≤ 768px):** a 52px top bar holds the toggle; the drawer always starts closed, and closes on
  navigation, backdrop tap or Escape. Escape never opens it.
- The Logout entry logs out (dispatches `logout`) before going to `/login`.

---

## AboutMeComponents

| Component | Purpose |
|-----------|---------|
| `FullPage.vue` | Full-viewport scroll container with section navigation (the desktop section boxes are keyboard buttons: "Go to <section>", `aria-current`) |
| `ProfilePicture.vue` | Circular hero image |
| `SideScrolling.vue` | Horizontal marquee of tech icons |
| `Projects.vue` | Project card grid; each card is a `<router-link>` to `/projects/<slug>` with a `:focus-visible` outline |
| `Experience.vue` | Job history list |
| `ConnectWithMe.vue` | Social / contact links |
| `AshEffect.vue` | Falling particle canvas animation |
