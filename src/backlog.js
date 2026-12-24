// Backlog (T-011): tasks that aren't on any day yet.
//
// Item shape:
//   { id, textString, createdAt,
//     updatedAt?, description?, attempts?, history?, source? }   (T-012, see taskMeta.js)
// `id` becomes the day item's `itemId` when the task is put on a day, and a day item moved back
// to the backlog keeps its `itemId` as `id`, so a task keeps one id (and its description,
// attempts and history) wherever it goes.
//
// Storage: like the recurring rules, one hidden "list object" saved through the existing lists
// API (parent_page 'backlog', fixed date), so no database migration is needed and it syncs per
// user. A local copy (localStorage 'backlog') makes it work logged out and loads instantly; the
// newer copy (by updatedAt) wins on load.
//
// Order (T-058): the backlog is shown in its array order, which the user sets by dragging (or
// Alt+Up/Down); a new task goes on top. Backlogs saved before that (no `ordered` flag) are sorted
// newest first once, on load; every save then stores the order with `ordered: true` (on the state
// and on the saved list).
//
// Iterations (T-068, src/backlogIterations.js): an item may carry `iterationId` ('wk-YYYY-MM-DD',
// planned into that week without a day); the iteration metadata (name, goal, ...) is
// `state.iterations`, saved as a second hidden list (lists[1], title 'Iterations') of the same
// list object, so it loads and saves with the backlog (one save, same newer-wins rule).

import { getList, createList } from './api.js';
import { getTodayDate, timeToMinutes } from './date.js';
import {
  readStoredDay, normalizeLists, buildListObject, dayStorageKey, localEditCopy, backendCopy,
  reconcileDay, applyReconcile, markVerified, recount,
} from './daySync.js';
import { carriedMeta, leaveDay, newItemMeta, setComplete, setDescription } from './taskMeta.js';
import { DEFAULT_ITEM_COLOR } from '@/theme';
import { normalizeIterations } from './backlogIterations.js';

export {
  iterationIdFor, iterationRange, isWeekIterationId, defaultIterationName, backlogSections, planItems,
  setIterationMeta, tasksFromPaste, itemIterationId, BACKLOG_SECTION,
} from './backlogIterations.js';

export const BACKLOG_PARENT_PAGE = 'backlog';
export const BACKLOG_DATE = '2000-01-01';
const STORAGE_KEY = 'backlog';
const DEFAULT_LIST_TITLE = 'Daily List'; // what the dashboard calls a day's first list
export const DEFAULT_ESTIMATE_MINUTES = 30;

export function emptyBacklog() {
  return { items: [], iterations: [], updatedAt: null, ordered: true };
}

function newId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return `b-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function newBacklogItem(text) {
  const now = new Date().toISOString();
  return { id: newId(), textString: String(text || '').trim(), createdAt: now, updatedAt: now, source: 'backlog' };
}

/**
 * The backlog item made from a day's item that is taken off `fromDate` (T-012): keeps its id,
 * description, attempts and history; an unfinished task on a past day counts one attempt.
 */
export function backlogItemFromDayItem(dayItem, fromDate, today = getTodayDate()) {
  const left = leaveDay(dayItem, fromDate, today);
  return {
    id: dayItem.itemId || newId(),
    textString: String(dayItem.textString || '').trim(),
    createdAt: dayItem.createdAt || left.updatedAt,
    ...carriedMeta(left),
    updatedAt: left.updatedAt,
  };
}

/** Newest first; items created in the same instant keep "added later = higher" (the old display order). */
function newestFirst(items) {
  return items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => String(b.item.createdAt || '').localeCompare(String(a.item.createdAt || '')) || b.index - a.index)
    .map(({ item }) => item);
}

function normalize(raw) {
  const state = emptyBacklog();
  if (!raw || typeof raw !== 'object') return state;
  const items = Array.isArray(raw.items)
    ? raw.items.filter((i) => i && String(i.textString || '').trim()).map((i) => ({ ...i, id: i.id || newId() }))
    : [];
  state.items = raw.ordered === true ? items : newestFirst(items); // T-058: sorted once
  state.iterations = normalizeIterations(raw.iterations); // T-068
  state.updatedAt = raw.updatedAt || null;
  return state;
}

function toListObject(state) {
  return {
    parent_page: BACKLOG_PARENT_PAGE,
    date: BACKLOG_DATE,
    lists: [
      { title: 'Backlog', visible: false, color: '#000000', ordered: true, items: state.items },
      // T-068: iteration metadata (names, goals, ...); items planned into a week carry its id
      { title: 'Iterations', visible: false, color: '#000000', items: state.iterations || [] },
    ],
    timestamp: state.updatedAt || new Date().toISOString(),
  };
}

function fromListObject(obj) {
  const list = obj && Array.isArray(obj.lists) ? obj.lists[0] : null;
  if (!list) return null;
  const meta = obj.lists.find((l, i) => i > 0 && l && l.title === 'Iterations');
  return normalize({ items: list.items, iterations: meta && meta.items, updatedAt: obj.timestamp, ordered: list.ordered });
}

export function loadLocalBacklog() {
  try {
    return normalize(JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null'));
  } catch (e) {
    return emptyBacklog();
  }
}

function saveLocal(state) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

// Backend saves run one at a time, in order, so a quick burst of edits can't land out of order
// (the last request to arrive is what the backend keeps).
let saveChain = Promise.resolve();
function queueBackendSave(state) {
  const run = saveChain.then(() => createList(toListObject(state)));
  saveChain = run.catch(() => {});
  return run;
}

/** Load the backlog: local copy, then the backend copy if logged in (newer wins). */
export async function loadBacklog(isAuthenticated) {
  const local = loadLocalBacklog();
  if (!isAuthenticated) return local;
  let remote;
  try {
    const response = await getList({ parent_page: BACKLOG_PARENT_PAGE, date: BACKLOG_DATE });
    remote = fromListObject(response && response.data);
  } catch (e) {
    return local;
  }
  const localIsNewer = local.updatedAt && (!remote || !remote.updatedAt || local.updatedAt > remote.updatedAt);
  if (localIsNewer) {
    // edits made offline (or whose backend save failed): push them up
    queueBackendSave(local).catch((e) => console.warn('Failed to sync the backlog to the backend:', e));
    return local;
  }
  const state = remote || local;
  saveLocal(state);
  return state;
}

/**
 * Save the backlog locally and (if logged in) to the backend. Returns the saved state.
 * A failed backend save is logged; the local copy is newer, so the next load pushes it again.
 */
export async function saveBacklog(state, isAuthenticated) {
  // what the app holds is in display order (it was loaded through normalize), so it is saved as is
  const next = { ...normalize({ ...state, ordered: true }), updatedAt: new Date().toISOString() };
  saveLocal(next);
  if (isAuthenticated) {
    try {
      await queueBackendSave(next);
    } catch (e) {
      console.warn('Failed to save the backlog to the backend:', e);
    }
  }
  return next;
}

// ── moving a backlog task onto a day ─────────────────────────────────────

export function formatTime(totalMinutes) {
  const t = Math.max(0, Math.min(totalMinutes, 24 * 60 - 1));
  const h = Math.floor(t / 60);
  const m = t % 60;
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')}${h >= 12 ? 'pm' : 'am'}`;
}

/** Where a task put on `date` starts by default (minutes): today the next quarter hour, else 9:00am. */
function defaultStartMinutes(date, now = new Date()) {
  if (date !== getTodayDate()) return 9 * 60;
  return Math.min(Math.ceil((now.getHours() * 60 + now.getMinutes()) / 15) * 15, 23 * 60 + 30);
}

/** The default start time ('8:15am') of a task put on `date` (see dayItemFromBacklog). */
export function defaultStartTime(date, now = new Date()) {
  return formatTime(defaultStartMinutes(date, now));
}

/**
 * The day-list item made from a backlog task. Today it starts at the next quarter hour, other
 * days at 9:00am (so it lands somewhere sensible on the day calendar); 30 minutes long.
 */
export function dayItemFromBacklog(backlogItem, date, now = new Date()) {
  const start = defaultStartMinutes(date, now);
  const startTime = formatTime(start);
  return {
    textString: backlogItem.textString,
    scheduledCheckbox: true,
    scheduledDate: date,
    scheduledTime: startTime,
    scheduledStartTime: startTime,
    scheduledEndTime: formatTime(start + DEFAULT_ESTIMATE_MINUTES),
    taskTimeEstimate: DEFAULT_ESTIMATE_MINUTES,
    recurringTask: false,
    recurringFrequency: null,
    dueDateCheckbox: false,
    dueDate: null,
    complete: false,
    ...carriedMeta(backlogItem),
    source: backlogItem.source || 'backlog',
    itemId: backlogItem.id, // the task keeps its id (T-012)
    backlogId: backlogItem.id,
    updatedAt: now.toISOString(),
  };
}

/**
 * A brand-new task for `date` (T-055, the board's "Add task" sheet): a full day item with a new
 * id. Start and estimate default like dayItemFromBacklog; `status` is 'todo' | 'in-progress' |
 * 'done' (done = complete, through setComplete); a blank description is left out.
 */
export function newDayTask({ text, date, status = 'todo', description = '', startTime = null, estimate = null }, now = new Date()) {
  const nowIso = now.toISOString();
  const typed = timeToMinutes(startTime);
  const start = typed === null ? defaultStartMinutes(date, now) : typed;
  const minutes = Math.round(Number(estimate)) > 0 ? Math.min(Math.round(Number(estimate)), 24 * 60) : DEFAULT_ESTIMATE_MINUTES;
  const begins = formatTime(start);
  const item = {
    ...newItemMeta('manual', nowIso),
    textString: String(text || '').trim(),
    scheduledCheckbox: true,
    scheduledDate: date,
    scheduledTime: begins,
    scheduledStartTime: begins,
    scheduledEndTime: formatTime(start + minutes),
    taskTimeEstimate: minutes,
    recurringTask: false,
    recurringFrequency: null,
    dueDateCheckbox: false,
    dueDate: null,
    complete: false,
    status: status === 'in-progress' || status === 'done' ? status : 'todo',
  };
  setComplete(item, item.status === 'done', { date, now: nowIso });
  setDescription(item, description, nowIso);
  return item;
}

/**
 * `lists` with `item` added to the first list (a list is created if there is none), or to the
 * list titled `into.title` (created with `into.color` if missing). A lone empty placeholder row
 * the list UI adds is replaced rather than kept. An item with the same itemId is replaced.
 */
export function addItemToLists(lists, item, into = null) {
  const next = normalizeLists(lists).map((l) => ({
    ...l,
    items: l.items.filter((i) => !(item.itemId && i && i.itemId === item.itemId)),
  }));
  let target;
  if (into && into.title) {
    target = next.find((l) => l.title === into.title);
    if (!target) {
      target = { title: into.title, items: [], visible: true, color: into.color || DEFAULT_ITEM_COLOR };
      next.push(target);
    }
  } else {
    if (!next.length) next.push({ title: DEFAULT_LIST_TITLE, items: [], visible: true, color: DEFAULT_ITEM_COLOR });
    target = next.find((l) => l.visible !== false) || next[0];
  }
  if (target.items.length === 1 && !String(target.items[0]?.textString || '').trim()) target.items = [];
  target.items.push({ ...item, color: item.color || target.color });
  return next;
}

/**
 * Append `item` to a day that isn't open in the UI. The day is loaded first (the backend copy
 * when logged in, which is what the dashboard would show; else the local copy), so nothing that
 * day already had is overwritten. Throws if the day can't be loaded or saved; then nothing has
 * changed.
 */
export async function appendItemToDay(date, item, isAuthenticated) {
  return appendItemsToDay(date, [{ item }], isAuthenticated);
}

/** Like appendItemToDay for several `{ item, into }` entries (see addItemToLists) in one save. */
export async function appendItemsToDay(date, entries, isAuthenticated) {
  return editDay(date, (base) => entries.reduce((acc, { item, into }) => addItemToLists(acc, item, into), base), isAuthenticated);
}

/**
 * Take the items with these itemIds off a day that isn't open in the UI (e.g. undoing an add,
 * T-055). Loaded and saved like appendItemsToDay; throws if that fails (then nothing changed).
 */
export async function removeItemsFromDay(date, itemIds, isAuthenticated) {
  const ids = new Set(itemIds);
  return editDay(date, (base) => normalizeLists(base).map((l) => ({
    ...l,
    items: l.items.filter((i) => !(i && ids.has(i.itemId))),
  })), isAuthenticated);
}

/**
 * Change a day that isn't open in the UI: `change(lists)` returns the new lists. The day is
 * loaded first (the backend copy when logged in, else the local copy), so nothing else that day
 * had is overwritten. Throws if the day can't be loaded or saved; then nothing has changed.
 */
async function editDay(date, change, isAuthenticated) {
  const stored = readStoredDay(date);
  let base = stored ? stored.lists : [];
  if (isAuthenticated) {
    const response = await getList({ parent_page: 'dashboard', date }); // throws on failure
    const data = response && response.data;
    // T-039: unsent edits of that day stay if they win against the backend copy (reconcileDay);
    // if the backend copy wins they are kept aside as for any load
    const outcome = reconcileDay(stored, data);
    if (outcome !== 'local' && outcome !== 'none' && outcome !== 'same') applyReconcile(date, outcome, stored, data);
    if (outcome !== 'local' && data && Array.isArray(data.lists)) base = data.lists;
  }
  const lists = change(base);
  if (!isAuthenticated) {
    const listObject = localEditCopy(date, lists);
    localStorage.setItem(dayStorageKey(date), JSON.stringify(listObject));
    return listObject;
  }
  const listObject = buildListObject(date, lists);
  // backend first: if the save fails nothing changes (the caller says so and keeps the task)
  const response = await createList(listObject);
  const savedTs = (response && response.data && response.data.timestamp) || listObject.timestamp;
  localStorage.setItem(dayStorageKey(date), JSON.stringify(backendCopy(date, lists, savedTs)));
  markVerified(date);
  recount();
  return listObject;
}
