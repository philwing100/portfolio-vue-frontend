// Backlog iterations (T-068): weekly "sprints" the backlog can be planned into, shown as sections
// above the unplanned Backlog. No imports but date.js, so it can be unit tested in Node.
//
// Model (inside the backlog list object, no migration):
// - A backlog item may carry `iterationId`. A weekly iteration's id is derived from its Monday:
//   'wk-YYYY-MM-DD'. So an item stays planned into its week even if the iteration metadata is
//   lost (an older app version saves the backlog with lists[0] only).
// - Optional metadata per iteration `{ id, name?, goal?, state?: 'future'|'active'|'closed',
//   closedAt?, summary? }` (state/summary: T-073), saved as lists[1] ('Iterations', hidden).
// - An item without `iterationId`, or with one that is neither a week id nor in the metadata, is
//   in the Backlog section.
// - `iterationId` is never carried onto day items (taskMeta CARRIED_FIELDS doesn't list it): a
//   task on a day belongs to that day's week.
//
// Weekly only. Two-week or custom-length iterations would need ids that aren't derived from a
// Monday (and a start/end in the metadata); left for later.

import { addDays, describeDate, formatDateRange, getTodayDate, startOfWeek } from './date.js';

export const WEEK_ID_PREFIX = 'wk-';
const WEEK_ID = /^wk-(\d{4}-\d{2}-\d{2})$/;
export const BACKLOG_SECTION = 'backlog'; // the key of the unplanned Backlog section

/** The id of the weekly iteration containing `date` ('wk-' + that week's Monday). */
export function iterationIdFor(date) {
  return `${WEEK_ID_PREFIX}${startOfWeek(date)}`;
}

/** `{ start, end }` (Monday, Sunday) of a weekly iteration id, or null if it isn't one. */
export function iterationRange(id) {
  const m = WEEK_ID.exec(String(id || ''));
  if (!m) return null;
  const start = m[1];
  const parsed = new Date(`${start}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== start) return null;
  if (startOfWeek(start) !== start) return null; // not a Monday
  return { start, end: addDays(start, 6) };
}

export function isWeekIterationId(id) {
  return iterationRange(id) !== null;
}

/** The default name of a week: 'This week', 'Next week', else 'Week of 11 Jan'. */
export function defaultIterationName(id, today = getTodayDate()) {
  const range = iterationRange(id);
  if (!range) return 'Iteration';
  const thisWeek = startOfWeek(today);
  if (range.start === thisWeek) return 'This week';
  if (range.start === addDays(thisWeek, 7)) return 'Next week';
  const d = describeDate(range.start);
  return `Week of ${d.day} ${d.month}`;
}

/** Iteration metadata as stored: objects with a string id, one per id (the last one wins), blanks dropped. */
export function normalizeIterations(raw) {
  if (!Array.isArray(raw)) return [];
  const byId = new Map();
  raw.forEach((it) => {
    if (!it || typeof it !== 'object' || typeof it.id !== 'string' || !it.id) return;
    const next = { ...it };
    ['name', 'goal'].forEach((key) => {
      if (typeof next[key] === 'string') next[key] = next[key].trim();
      if (!next[key]) delete next[key];
    });
    byId.set(next.id, next);
  });
  return [...byId.values()];
}

/** The section an item is in: its iterationId when that is a week or a known iteration, else null (Backlog). */
export function itemIterationId(item, iterations = []) {
  const id = item && item.iterationId;
  if (!id || typeof id !== 'string') return null;
  if (isWeekIterationId(id)) return id;
  return iterations.some((it) => it.id === id) ? id : null;
}

/**
 * The backlog's sections, in order: past weeks that still have planned items (`ended`), This
 * week, Next week, later weeks that have items or metadata (a week planned with "+ Plan a later
 * week" is stored as metadata), then the Backlog. Closed iterations (T-073) are left out unless
 * they still have items. Each section: `{ key, id, start, end, range, name, defaultName, goal,
 * ended, current, items }` (`id` null and `key` 'backlog' for the Backlog). `items` keep the
 * array order (= rank, T-058).
 */
export function backlogSections(items, iterations = [], today = getTodayDate()) {
  const meta = new Map(normalizeIterations(iterations).map((it) => [it.id, it]));
  const groups = new Map();
  const unplanned = [];
  (items || []).forEach((item) => {
    const id = itemIterationId(item, [...meta.values()]);
    if (!id) {
      unplanned.push(item);
      return;
    }
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(item);
  });

  const thisWeek = iterationIdFor(today);
  const nextWeek = iterationIdFor(addDays(startOfWeek(today), 7));
  const ids = new Set([thisWeek, nextWeek, ...groups.keys()]);
  meta.forEach((it, id) => {
    const range = iterationRange(id);
    if (range && range.start > startOfWeek(today) && it.state !== 'closed') ids.add(id);
  });

  const weeks = [...ids]
    .filter((id) => isWeekIterationId(id))
    .sort()
    .map((id) => {
      const range = iterationRange(id);
      const it = meta.get(id) || {};
      const defaultName = defaultIterationName(id, today);
      return {
        key: id,
        id,
        start: range.start,
        end: range.end,
        range: formatDateRange(range.start, range.end),
        name: it.name || defaultName,
        defaultName,
        goal: it.goal || '',
        state: it.state || null,
        ended: range.end < today,
        current: id === thisWeek,
        items: groups.get(id) || [],
      };
    })
    .filter((s) => s.items.length || !s.ended);
  // planned into a non-week iteration (none yet; kept so such items aren't lost): after the weeks
  const others = [...groups.keys()].filter((id) => !isWeekIterationId(id)).map((id) => {
    const it = meta.get(id) || {};
    return {
      key: id, id, start: null, end: null, range: '', name: it.name || 'Iteration', defaultName: 'Iteration',
      goal: it.goal || '', state: it.state || null, ended: false, current: false, items: groups.get(id),
    };
  });
  return [
    ...weeks,
    ...others,
    {
      key: BACKLOG_SECTION, id: null, start: null, end: null, range: '', name: 'Backlog', defaultName: 'Backlog',
      goal: '', state: null, ended: false, current: false, items: unplanned,
    },
  ];
}

/**
 * `items` with the items whose ids are in `ids` planned into `iterationId` (null = the Backlog)
 * at position `index` among that section's items (the array order filtered to the section; an
 * index past the end = at the bottom). Moved items keep their relative order and get `updatedAt`.
 * Returns a new array; the items moved are new objects.
 */
export function planItems(items, ids, iterationId, index, iterations = [], now = new Date().toISOString()) {
  const wanted = new Set(ids);
  const target = iterationId || null;
  const moving = [];
  const rest = [];
  (items || []).forEach((item) => {
    if (!wanted.has(item.id)) {
      rest.push(item);
      return;
    }
    const next = { ...item, updatedAt: now };
    if (target) next.iterationId = target;
    else delete next.iterationId;
    moving.push(next);
  });
  if (!moving.length) return [...(items || [])];
  const known = normalizeIterations(iterations);
  const inSection = [];
  rest.forEach((item, at) => {
    if (itemIterationId(item, known) === target) inSection.push(at);
  });
  let insertAt;
  const i = Math.max(0, Math.floor(Number.isFinite(index) ? index : inSection.length));
  if (i < inSection.length) insertAt = inSection[i];
  else if (inSection.length) insertAt = inSection[inSection.length - 1] + 1;
  else insertAt = target ? rest.length : 0; // an empty section: weeks at the end, the Backlog on top
  return [...rest.slice(0, insertAt), ...moving, ...rest.slice(insertAt)];
}

/** `iterations` with the metadata of `id` changed by `patch` (blank name/goal = the default / none). */
export function setIterationMeta(iterations, id, patch) {
  const list = normalizeIterations(iterations);
  const at = list.findIndex((it) => it.id === id);
  const next = { ...(at >= 0 ? list[at] : { id }), ...patch, id };
  const [clean] = normalizeIterations([next]);
  const out = [...list];
  if (at >= 0) out[at] = clean;
  else out.push(clean);
  return out;
}

/**
 * Tasks from pasted text: one per non-empty line, trimmed, list bullets ('- ', '* ', '• ',
 * '1. ', '2) ', '[ ] ') removed, at most `max`.
 */
export function tasksFromPaste(text, max = 50) {
  return String(text || '')
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/^(?:[-*•+]\s+|\d+[.)]\s+|\[[ xX]?\]\s+)+/, '').trim())
    .filter(Boolean)
    .slice(0, max)
    .map((line) => line.slice(0, 500)); // the add field's maxlength
}
