// T-053: the command menu's "Add task" line and its command filter. No '@/' imports, so this
// module also runs in Node unit tests (e2e/command-menu.spec.js).
//
//   parseTaskLine('Dentist tomorrow 3pm', '2026-12-09')
//     -> { text: 'Dentist', date: '2026-12-10', dayGiven: true, startTime: '3:00pm', endTime: null, minutes: null, chips: [...] }
//   parseTaskLine('Plan sprint', '2026-12-09') -> { text: 'Plan sprint', date: '2026-12-09', dayGiven: false, ... }
//
// Day words (whole words, any case): today, tonight, tomorrow (tmrw, tmr), and weekday names
// (sun, mon, tue/tues, wed, thu/thur/thurs, fri, sat, or the full name), optionally after "on" or
// "this". A weekday is the next such day, today included ("wed" on a Wednesday is today);
// "next <weekday>" is that day in next week (weeks start on Monday, like the calendar). If a line
// has several day words, the last one counts. Times and durations come from parseQuickAdd (T-051).
// If removing the day word would leave no title, it stays part of the title.

import { parseQuickAdd } from './quickAddParse.js';

const WEEKDAY_INDEX = {
  sun: 0, sunday: 0,
  mon: 1, monday: 1,
  tue: 2, tues: 2, tuesday: 2,
  wed: 3, weds: 3, wednesday: 3,
  thu: 4, thur: 4, thurs: 4, thursday: 4,
  fri: 5, friday: 5,
  sat: 6, saturday: 6,
};

const DAY_WORD = `today|tonight|tomorrow|tmrw|tmr|${Object.keys(WEEKDAY_INDEX).sort((a, b) => b.length - a.length).join('|')}`;
const DAY_RE = new RegExp(`(?:^|\\s)(?:(on|this|next)\\s+)?(${DAY_WORD})(?=\\s|$|[,.;!?])`, 'gi');

function parseYmd(ymd) {
  const [y, m, d] = String(ymd).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

/** `ymd` moved by `n` days (UTC-safe, 'YYYY-MM-DD'). */
export function shiftDate(ymd, n) {
  const d = parseYmd(ymd);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** The date a day word means, seen from `today`. */
export function resolveDayWord(word, today, modifier = '') {
  const w = String(word).toLowerCase();
  if (w === 'today' || w === 'tonight') return today;
  if (w === 'tomorrow' || w === 'tmrw' || w === 'tmr') return shiftDate(today, 1);
  const target = WEEKDAY_INDEX[w];
  if (target === undefined) return null;
  const todayIndex = parseYmd(today).getUTCDay();
  if (String(modifier).toLowerCase() === 'next') {
    // Monday-start weeks: next week's Monday, then the weekday in that week
    const toNextMonday = ((8 - todayIndex) % 7) || 7;
    return shiftDate(today, toNextMonday + ((target + 6) % 7));
  }
  return shiftDate(today, (target - todayIndex + 7) % 7);
}

function tidy(text) {
  return text.replace(/\s+/g, ' ').replace(/\s+([,.;!?])/g, '$1').replace(/^[\s,;:–—-]+|[\s,;:–—-]+$/g, '').trim();
}

/**
 * Parse the command menu's input as a task for some day.
 * @param {string} input
 * @param {string} today 'YYYY-MM-DD'
 */
export function parseTaskLine(input, today) {
  const original = String(input || '').trim();
  let rest = original;
  let date = today;
  let dayGiven = false;

  let last = null;
  DAY_RE.lastIndex = 0;
  let m;
  while ((m = DAY_RE.exec(original)) !== null) last = m;
  if (last) {
    const without = tidy(`${original.slice(0, last.index)} ${original.slice(last.index + last[0].length)}`);
    const resolved = resolveDayWord(last[2], today, last[1]);
    if (without && resolved) {
      rest = without;
      date = resolved;
      dayGiven = true;
    }
  }

  const q = parseQuickAdd(rest);
  return {
    text: q.text, date, dayGiven, startTime: q.startTime, endTime: q.endTime, minutes: q.minutes, chips: q.chips,
  };
}

/**
 * The commands whose words match the query: every typed word must start a word of the
 * command's label or keywords (any case). Order is kept.
 * @param {Array<{ label: string, keywords?: string }>} commands
 */
export function filterCommands(commands, query) {
  const words = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return commands.slice();
  return commands.filter((c) => {
    const haystack = `${c.label} ${c.keywords || ''}`.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    return words.every((w) => haystack.some((h) => h.startsWith(w)));
  });
}
