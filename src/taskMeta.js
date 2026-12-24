// Task metadata (T-012).
//
// Optional fields every task ("item") can carry, stored in the day's list JSON like the rest
// (no database migration). Items saved before T-012 have none of them and keep working.
//   itemId       stable UUID (T-010; serves as the task's `id`): survives edits, reordering,
//                moving between days and to/from the backlog
//   description  free text, multi-line
//   createdAt    ISO time the task was created (backfilled on load for older items)
//   updatedAt    ISO time of the last edit made in the app (text, description, times, status)
//   completedAt  ISO time it was completed; set/cleared together with `complete`
//   attempts     how often it sat on a past day unfinished and was moved off it
//   history      [{ date, outcome: 'completed' | 'missed' | 'moved' }], newest last, capped
//   source       'manual' | 'backlog' | 'recurring' (later 'google', T-009)
//
// "Missed" is only counted on a user action (moving an unfinished task off a past day, either
// with "Move to today" or "Backlog"), never by a background job, so counts never change by
// surprise. Recurring rules keep their own completed/missed counters (see recurring.js).

import { newItemId } from './itemIds.js';

export const HISTORY_LIMIT = 50;
export const MAX_DESCRIPTION_LENGTH = 4000;

/** Fields that travel with a task when it moves between days and the backlog. */
const CARRIED_FIELDS = ['description', 'createdAt', 'attempts', 'history', 'source'];

const nowIso = () => new Date().toISOString();

/** Id + timestamps for a brand-new item. */
export function newItemMeta(source = 'manual', now = nowIso()) {
  return { itemId: newItemId(), createdAt: now, updatedAt: now, source };
}

/** The metadata of `item` worth keeping when it is moved or split (only fields it has). */
export function carriedMeta(item) {
  const out = {};
  if (!item || typeof item !== 'object') return out;
  CARRIED_FIELDS.forEach((key) => {
    if (item[key] !== undefined && item[key] !== null && item[key] !== '') out[key] = item[key];
  });
  if (Array.isArray(out.history)) out.history = out.history.map((h) => ({ ...h }));
  return out;
}

/** Mark `item` as edited now (in place). */
export function touch(item, now = nowIso()) {
  if (item && typeof item === 'object') item.updatedAt = now;
  return item;
}

/**
 * Backfill `createdAt` in place. Called only when a day is being saved anyway, so older items
 * get it on their next save without an extra write (or Google export push) per old day viewed.
 * @returns {boolean} whether anything changed
 */
export function ensureCreatedAt(lists, now = nowIso()) {
  let changed = false;
  (Array.isArray(lists) ? lists : []).forEach((list) => {
    (list && Array.isArray(list.items) ? list.items : []).forEach((item) => {
      if (item && typeof item === 'object' && !item.createdAt) {
        item.createdAt = now;
        changed = true;
      }
    });
  });
  return changed;
}

function withHistory(item, entry) {
  return [...(Array.isArray(item.history) ? item.history : []), entry].slice(-HISTORY_LIMIT);
}

/**
 * Complete or un-complete `item` in place: `completedAt` is set/cleared and a 'completed'
 * history entry for `date` is added/removed. No-op if `complete` doesn't change.
 */
export function setComplete(item, complete, { date = null, now = nowIso() } = {}) {
  if (!item || typeof item !== 'object') return item;
  const want = !!complete;
  if (!!item.complete === want) {
    item.complete = want;
    return item;
  }
  item.complete = want;
  if (want) {
    item.completedAt = now;
    if (date) item.history = withHistory(item, { date, outcome: 'completed' });
  } else {
    delete item.completedAt;
    if (date && Array.isArray(item.history)) {
      const index = item.history.map((h) => h && h.outcome === 'completed' && h.date === date).lastIndexOf(true);
      if (index !== -1) item.history = item.history.filter((_, i) => i !== index);
    }
  }
  item.updatedAt = now;
  return item;
}

/** Would moving `item` off `fromDate` count as a missed attempt? */
export function isMissedOn(item, fromDate, today) {
  return !!item && !item.complete && !!fromDate && fromDate < today && !!String(item.textString || '').trim();
}

/**
 * A copy of `item` as it leaves `fromDate` (for another day or the backlog). An unfinished task
 * on a past day counts one attempt ('missed'); otherwise it is just 'moved'.
 */
export function leaveDay(item, fromDate, today, now = nowIso()) {
  const next = { ...item };
  if (isMissedOn(item, fromDate, today)) {
    next.attempts = (Number(item.attempts) || 0) + 1;
    next.history = withHistory(item, { date: fromDate, outcome: 'missed' });
  } else if (fromDate) {
    next.history = withHistory(item, { date: fromDate, outcome: 'moved' });
  }
  next.updatedAt = now;
  return next;
}

/** Normalise a description typed by the user: '' means none. */
export function cleanDescription(text) {
  const value = String(text == null ? '' : text).slice(0, MAX_DESCRIPTION_LENGTH);
  return value.trim() ? value : '';
}

/** Set (or remove, when blank) `item.description` in place; returns whether it changed. */
export function setDescription(item, text, now = nowIso()) {
  const value = cleanDescription(text);
  const before = item.description || '';
  if (value === before) return false;
  if (value) item.description = value;
  else delete item.description;
  item.updatedAt = now;
  return true;
}

/** "Missed 2×" style label for an attempt count, or '' for none. */
export function attemptsLabel(item) {
  const n = Number(item && item.attempts) || 0;
  return n > 0 ? `Missed ${n}×` : '';
}

/** Short local date/time, e.g. "9 Dec 14:05". */
export function shortDateTime(iso) {
  const ms = iso ? Date.parse(iso) : NaN;
  if (Number.isNaN(ms)) return '';
  const d = new Date(ms);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${d.getDate()} ${months[d.getMonth()]} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** "Created 9 Dec 14:05 · Done 9 Dec 15:00 · Missed 2×" (the item editor and the board's task sheet). */
export function metaLine(item) {
  if (!item) return '';
  const parts = [];
  if (item.createdAt) parts.push(`Created ${shortDateTime(item.createdAt)}`);
  if (item.complete && item.completedAt) parts.push(`Done ${shortDateTime(item.completedAt)}`);
  const missed = attemptsLabel(item);
  if (missed) parts.push(missed);
  return parts.join(' · ');
}

/** How often a recurring rule type repeats, in words ('daily', 'every few days'), or ''. */
export function repeatLabel(type) {
  return { daily: 'daily', weekly: 'weekly', monthly: 'monthly', interval: 'every few days' }[type] || '';
}
