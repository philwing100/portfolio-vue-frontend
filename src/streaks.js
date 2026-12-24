// Habit streaks (T-036): the one place that maps API rows to the habit shape the components use,
// plus the logged-out localStorage copy and the streak rules shared with the backend.
//
// Habit shape: { id, title, notes, goal, tag, currentStreak, highestStreak, days, lastUpdated, color }
// `days` is a weekday bitmask: Mon = 1, Tue = 2, … Sat = 32, Sun = 64 (backend services/streaks.js,
// src/recurring.js WEEKDAY_BITS). `lastUpdated` is 'YYYY-MM-DD' (local date) or null.

export const STORAGE_KEY = 'streaks';
export const ALL_DAYS = 0b1111111;

const pad = (n) => String(n).padStart(2, '0');

/** Local YYYY-MM-DD for a Date (default now). */
export function localYmd(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * 'YYYY-MM-DD…' string or Date → 'YYYY-MM-DD', else null. Strings are sliced, not parsed, so a
 * date never shifts by a day in time zones west of UTC.
 */
export function toYmd(value) {
  if (value == null || value === '') return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : localYmd(value);
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value));
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

const num = (v, fallback = 0) => (v == null || v === '' || !Number.isFinite(Number(v)) ? fallback : Number(v));
const pick = (row, ...keys) => keys.map((k) => row[k]).find((v) => v !== undefined);

/** API row (snake_case from Supabase; camelCase/legacy MySQL names as a fallback) → habit. */
export function fromApi(row = {}) {
  const id = pick(row, 'streak_id', 'streakID', 'streakId', 'id');
  return {
    id: id == null ? null : Number(id),
    title: row.title ?? '',
    notes: row.notes ?? '',
    goal: num(row.goal, 1),
    tag: row.tag ?? '',
    currentStreak: num(pick(row, 'current_streak', 'currentStreak')),
    highestStreak: num(pick(row, 'highest_streak', 'highestStreak')),
    days: num(row.days, ALL_DAYS),
    lastUpdated: toYmd(pick(row, 'last_updated', 'lastUpdated')),
    color: (row.color ?? '').trim() || '#00BFFF',
  };
}

/** Habit → the `updatedHabit` the backend's updateStreak expects. No id for a new habit. */
export function toApi(habit) {
  const out = {
    title: (habit.title ?? '').trim(),
    notes: habit.notes ?? '',
    goal: num(habit.goal, 1),
    tag: habit.tag ?? '',
    days: num(habit.days, ALL_DAYS),
    color: habit.color || '#00BFFF',
    lastUpdated: habit.lastUpdated ?? null,
  };
  if (habit.id != null) out.id = habit.id;
  return out;
}

/** Bit for a Date's weekday: Monday → 1 … Sunday → 64. */
export function weekdayBit(date = new Date()) {
  return 1 << ((date.getDay() + 6) % 7);
}

export function isScheduledOn(habit, date = new Date()) {
  return (num(habit.days, ALL_DAYS) & weekdayBit(date)) > 0;
}

export function canCheckIn(habit, today = new Date()) {
  return isScheduledOn(habit, today) && habit.lastUpdated !== localYmd(today);
}

/** The habit after today's check-in (does not mutate). */
export function checkedIn(habit, today = new Date()) {
  const currentStreak = num(habit.currentStreak) + 1;
  return {
    ...habit,
    currentStreak,
    highestStreak: Math.max(currentStreak, num(habit.highestStreak)),
    lastUpdated: localYmd(today),
  };
}

const DAY_MS = 24 * 60 * 60 * 1000;
const dayNumber = (ymd) => {
  const [y, m, d] = ymd.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / DAY_MS);
};

/**
 * Same rule as the backend (services/streaks.js): broken when lastUpdated is empty or a scheduled
 * weekday strictly between lastUpdated and today was missed. Mask 0 counts as every day.
 */
export function isStreakBroken({ lastUpdated, today, days }) {
  const last = toYmd(lastUpdated);
  if (!last) return true;
  const now = toYmd(today) || localYmd();
  const mask = (num(days) & ALL_DAYS) || ALL_DAYS;
  const from = dayNumber(last);
  const to = dayNumber(now);
  if (to - from > 7) return true;
  for (let d = from + 1; d < to; d += 1) {
    const jsDay = new Date(d * DAY_MS).getUTCDay();
    if (mask & (1 << ((jsDay + 6) % 7))) return true;
  }
  return false;
}

/** Logged-out copy: apply the reset rule locally (the backend does it for logged-in users). */
export function withResets(habits, today = localYmd()) {
  return habits.map((h) => (h.currentStreak > 0 && isStreakBroken({ lastUpdated: h.lastUpdated, today, days: h.days })
    ? { ...h, currentStreak: 0 }
    : h));
}

/** Demo habits for a logged-out visitor with nothing stored; last done yesterday so their streaks show. */
export function demoHabits(now = new Date()) {
  const yesterday = localYmd(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
  return [
    { id: 1, title: 'Exercise', notes: '', goal: 5, tag: 'Fitness', currentStreak: 4, highestStreak: 5, days: ALL_DAYS, lastUpdated: yesterday, color: '#FF0000' },
    { id: 2, title: 'Competitive Coding', notes: '', goal: 5, tag: 'Productivity', currentStreak: 1, highestStreak: 5, days: ALL_DAYS, lastUpdated: yesterday, color: '#00BFFF' },
    { id: 3, title: 'Daily Reading', notes: '', goal: 7, tag: 'Mindset', currentStreak: 4, highestStreak: 4, days: ALL_DAYS, lastUpdated: yesterday, color: '#7CFC00' },
  ];
}

/** Stored habits (logged out), or null when nothing valid is stored. */
export function loadLocalHabits(storage = window.localStorage) {
  try {
    const parsed = JSON.parse(storage.getItem(STORAGE_KEY));
    const list = Array.isArray(parsed) ? parsed : parsed?.habits;
    return Array.isArray(list) ? list.map(fromApi) : null;
  } catch {
    return null;
  }
}

export function saveLocalHabits(habits, storage = window.localStorage) {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify({ habits: habits.map((h) => fromApi(h)), updatedAt: new Date().toISOString() }));
  } catch {
    // storage full or blocked: the habits still work for this visit
  }
}

export function nextLocalId(habits) {
  return habits.reduce((max, h) => Math.max(max, Number(h.id) || 0), 0) + 1;
}
