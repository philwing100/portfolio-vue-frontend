// Recurring tasks (T-006).
//
// A rule describes a task that should appear on the dashboard on matching days:
//   {
//     id, text, listTitle, color,
//     startTime: 'h:mmam' | '', durationMinutes,
//     startDate: 'YYYY-MM-DD', endDate: 'YYYY-MM-DD' | null,
//     type: 'daily' | 'weekly' | 'interval' | 'monthly',
//     days: bitmask Mon=1 … Sun=64          (weekly; same bits as DaysOfTheWeek.vue)
//     intervalDays: n                       (interval: every n days from startDate)
//     dayOfMonth: 1–31                      (monthly; 29–31 fall back to the month's last day)
//     active: boolean,                      (paused rules create nothing)
//     createdAt, updatedAt
//   }
//
// Storage: the rules live in one "list object" saved through the existing lists API
// (parent_page 'recurring-tasks', fixed date), so no database migration is needed and they
// sync per user like the dashboard. A ledger records which (rule, date) instances were
// already created, so deleting an instance doesn't bring it back.
//
// Instances are created lazily when a day is opened on the dashboard, only for today and
// future days (never back-filled into the past), and carry `recurringTaskId` +
// `recurringDate` so each is created once and can be edited/completed/deleted on its own.

import { getList, createList } from './api.js';
import { getTodayDate, addDays } from './date.js';
import { newItemId } from './itemIds.js';

export const RULES_PARENT_PAGE = 'recurring-tasks';
export const RULES_DATE = '2000-01-01';
const STORAGE_KEY = 'recurring-tasks';
const LEDGER_KEEP_DAYS = 400;

export const WEEKDAY_BITS = [1, 2, 4, 8, 16, 32, 64]; // Mon … Sun

// ── dates ────────────────────────────────────────────────────────────────

function parts(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  return { y, m, d };
}

function utc(ymd) {
  const { y, m, d } = parts(ymd);
  return Date.UTC(y, m - 1, d);
}

function daysBetween(a, b) {
  return Math.round((utc(b) - utc(a)) / 86400000);
}

/** Mon=0 … Sun=6 */
function weekdayIndex(ymd) {
  return (new Date(utc(ymd)).getUTCDay() + 6) % 7;
}

/** DaysOfTheWeek bit for the weekday of ymd */
export function weekdayBit(ymd) {
  return WEEKDAY_BITS[weekdayIndex(ymd)];
}

function lastDayOfMonth(ymd) {
  const { y, m } = parts(ymd);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

// ── rules ────────────────────────────────────────────────────────────────

export function newRuleId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return `r-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Does `rule` produce an instance on `ymd`? */
export function ruleMatchesDate(rule, ymd) {
  if (!rule || rule.active === false || !rule.startDate) return false;
  if (ymd < rule.startDate) return false;
  if (rule.endDate && ymd > rule.endDate) return false;

  switch (rule.type) {
    case 'daily':
      return true;
    case 'weekly':
      return (Number(rule.days) & WEEKDAY_BITS[weekdayIndex(ymd)]) !== 0;
    case 'interval': {
      const n = Math.max(1, Number(rule.intervalDays) || 1);
      return daysBetween(rule.startDate, ymd) % n === 0;
    }
    case 'monthly': {
      const want = Math.min(Math.max(1, Number(rule.dayOfMonth) || 1), 31);
      const { d } = parts(ymd);
      return d === Math.min(want, lastDayOfMonth(ymd));
    }
    default:
      return false;
  }
}

/** Human description, e.g. "Every Mon, Wed at 9:00am". */
export function describeRule(rule) {
  const names = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  let when;
  switch (rule.type) {
    case 'daily': when = 'Every day'; break;
    case 'weekly': {
      const days = names.filter((_, i) => Number(rule.days) & WEEKDAY_BITS[i]);
      when = days.length ? `Every ${days.join(', ')}` : 'Weekly (no days chosen)';
      break;
    }
    case 'interval': when = `Every ${rule.intervalDays} day${Number(rule.intervalDays) === 1 ? '' : 's'}`; break;
    case 'monthly': when = `Monthly on day ${rule.dayOfMonth}`; break;
    default: when = 'Unknown';
  }
  return `${when}${rule.startTime ? ` at ${rule.startTime}` : ''}`;
}

export function validateRule(rule) {
  const errors = [];
  if (!String(rule.text || '').trim()) errors.push('Task text is required.');
  if (!rule.startDate) errors.push('Start date is required.');
  if (rule.endDate && rule.startDate && rule.endDate < rule.startDate) errors.push('End date is before the start date.');
  if (rule.type === 'weekly' && !Number(rule.days)) errors.push('Choose at least one weekday.');
  if (rule.type === 'interval' && !(Number(rule.intervalDays) >= 1)) errors.push('Repeat interval must be at least 1 day.');
  if (rule.type === 'monthly' && !(Number(rule.dayOfMonth) >= 1 && Number(rule.dayOfMonth) <= 31)) errors.push('Day of month must be 1–31.');
  if (!['daily', 'weekly', 'interval', 'monthly'].includes(rule.type)) errors.push('Choose how often it repeats.');
  return errors;
}

// ── instances ────────────────────────────────────────────────────────────

function addMinutes(time, minutes) {
  const m = /^(\d{1,2}):(\d{2})(am|pm)$/i.exec(time || '');
  if (!m) return '';
  let h = parseInt(m[1], 10) % 12;
  if (m[3].toLowerCase() === 'pm') h += 12;
  const total = Math.min(h * 60 + parseInt(m[2], 10) + minutes, 24 * 60 - 1);
  const hh = Math.floor(total / 60);
  const mm = total % 60;
  return `${hh % 12 === 0 ? 12 : hh % 12}:${String(mm).padStart(2, '0')}${hh >= 12 ? 'pm' : 'am'}`;
}

export function buildInstance(rule, ymd) {
  const duration = Math.max(5, Number(rule.durationMinutes) || 30);
  const start = rule.startTime || '';
  return {
    itemId: newItemId(),
    textString: rule.text,
    scheduledCheckbox: !!start,
    scheduledDate: ymd,
    scheduledTime: start,
    scheduledStartTime: start,
    scheduledEndTime: start ? addMinutes(start, duration) : '',
    taskTimeEstimate: duration,
    color: rule.color || undefined,
    recurringTask: true,
    recurringFrequency: rule.type,
    recurringTaskId: rule.id,
    recurringDate: ymd,
    dueDateCheckbox: false,
    dueDate: null,
    complete: false,
  };
}

/**
 * Add the instances due on `ymd` to `lists`.
 * @returns {{ lists, created: string[] }} new lists (unchanged if nothing was due) and the ids
 *   of the rules that produced an instance (to record in the ledger).
 */
export function applyRules(lists, ymd, state, today = getTodayDate()) {
  const created = [];
  if (!state || !Array.isArray(state.rules) || ymd < today) return { lists, created };

  let next = Array.isArray(lists) ? lists.map((l) => ({ ...l, items: [...(l.items || [])] })) : [];
  const existing = new Set(
    next.flatMap((l) => l.items).filter((i) => i && i.recurringTaskId && i.recurringDate === ymd)
      .map((i) => i.recurringTaskId)
  );

  state.rules.forEach((rule) => {
    if (!ruleMatchesDate(rule, ymd)) return;
    if (existing.has(rule.id)) return;
    if ((state.ledger?.[rule.id] || []).includes(ymd)) return; // created before (maybe deleted since)

    const title = rule.listTitle || 'Recurring';
    let list = next.find((l) => (l.title || '') === title);
    if (!list) {
      list = { title, items: [], visible: true, color: rule.color || '#2196f3' };
      next.push(list);
    }
    // replace an empty placeholder row the UI adds to new lists
    const blank = list.items.findIndex((i) => i && !String(i.textString || '').trim() && !i.recurringTaskId);
    if (blank !== -1 && list.items.length === 1) list.items.splice(blank, 1);
    list.items.push(buildInstance(rule, ymd));
    created.push(rule.id);
  });

  return { lists: created.length ? next : lists, created };
}

// ── storage ──────────────────────────────────────────────────────────────

export function emptyState() {
  return { rules: [], ledger: {}, updatedAt: null };
}

function normalizeState(raw) {
  const state = emptyState();
  if (!raw || typeof raw !== 'object') return state;
  state.rules = Array.isArray(raw.rules) ? raw.rules : [];
  state.ledger = raw.ledger && typeof raw.ledger === 'object' ? raw.ledger : {};
  state.updatedAt = raw.updatedAt || null;
  return state;
}

/** The rules are stored as a single hidden list whose `items` are the rules. */
function toListObject(state) {
  return {
    parent_page: RULES_PARENT_PAGE,
    date: RULES_DATE,
    lists: [{ title: '__recurring_rules__', visible: false, color: '#000000', items: state.rules, ledger: state.ledger }],
    timestamp: state.updatedAt || new Date().toISOString(),
  };
}

function fromListObject(obj) {
  const list = obj && Array.isArray(obj.lists) ? obj.lists[0] : null;
  if (!list) return null;
  return normalizeState({ rules: list.items, ledger: list.ledger, updatedAt: obj.timestamp });
}

export function loadLocal() {
  try {
    return normalizeState(JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null'));
  } catch (e) {
    return emptyState();
  }
}

function saveLocal(state) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

/** Load rules: local copy first, then the backend copy if logged in (newest wins). */
export async function loadRules(isAuthenticated) {
  const local = loadLocal();
  if (!isAuthenticated) return local;
  try {
    const response = await getList({ parent_page: RULES_PARENT_PAGE, date: RULES_DATE });
    const remote = fromListObject(response && response.data);
    if (!remote) return local;
    const useRemote = !local.updatedAt || (remote.updatedAt && remote.updatedAt >= local.updatedAt);
    const state = useRemote ? remote : local;
    saveLocal(state);
    return state;
  } catch (e) {
    return local;
  }
}

function pruneLedger(ledger, today = getTodayDate()) {
  const cutoff = addDays(today, -LEDGER_KEEP_DAYS);
  const out = {};
  Object.entries(ledger || {}).forEach(([id, dates]) => {
    const kept = (dates || []).filter((d) => d >= cutoff);
    if (kept.length) out[id] = kept;
  });
  return out;
}

/** Save rules locally and (if logged in) to the backend. Returns the saved state. */
export async function saveRules(state, isAuthenticated) {
  const next = { ...normalizeState(state), ledger: pruneLedger(state.ledger), updatedAt: new Date().toISOString() };
  saveLocal(next);
  if (isAuthenticated) {
    try {
      await createList(toListObject(next));
    } catch (e) {
      console.warn('Failed to save recurring tasks to the backend:', e);
    }
  }
  return next;
}

/** Record that `ruleIds` produced an instance on `ymd`. */
export function recordCreated(state, ruleIds, ymd) {
  const ledger = { ...(state.ledger || {}) };
  ruleIds.forEach((id) => {
    ledger[id] = Array.from(new Set([...(ledger[id] || []), ymd]));
  });
  return { ...state, ledger };
}

export async function upsertRule(rule, isAuthenticated) {
  const state = await loadRules(isAuthenticated);
  const now = new Date().toISOString();
  const saved = { ...rule, id: rule.id || newRuleId(), updatedAt: now, createdAt: rule.createdAt || now };
  const rules = state.rules.some((r) => r.id === saved.id)
    ? state.rules.map((r) => (r.id === saved.id ? saved : r))
    : [...state.rules, saved];
  const next = await saveRules({ ...state, rules }, isAuthenticated);
  return { rule: saved, state: next };
}

export async function deleteRule(id, isAuthenticated) {
  const state = await loadRules(isAuthenticated);
  return saveRules({ ...state, rules: state.rules.filter((r) => r.id !== id) }, isAuthenticated);
}
