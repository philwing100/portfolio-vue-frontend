// T-009: turn Google Calendar events (from the backend, see src/googleCalendarEvents.js) into
// read-only calendar items for the day/week/month views, placed on the browser's local days.
//
// Event (API):  { id, calendarId, summary, location, allDay, start, end (UTC ISO, timed),
//                 startDate, endDate (YYYY-MM-DD, all-day, end exclusive), color, htmlLink }
// Item (views): same shape as calendarItems.js items plus { google: true, allDay, htmlLink, title }
//               start/end are minutes after local midnight (null for all-day).
import { formatMinutes } from './calendarItems.js';
import { addDays } from '../../date.js';

const DAY_MINUTES = 24 * 60;
const MIN_TIMED_MINUTES = 15; // zero-length events still get a visible slot

const pad = (n) => String(n).padStart(2, '0');

/** Local YYYY-MM-DD of a Date. */
export function localYmd(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const minutesOf = (d) => d.getHours() * 60 + d.getMinutes();

/** Dates from a to b inclusive (YYYY-MM-DD). */
function datesBetween(a, b) {
  const out = [];
  for (let d = a; d <= b && out.length < 400; d = addDays(d, 1)) out.push(d);
  return out;
}

/** Timed event that should be shown like an all-day event (24 h or longer). */
const isLong = (ev) => !ev.allDay && Date.parse(ev.end) - Date.parse(ev.start) >= DAY_MINUTES * 60 * 1000;

/** The local dates an event appears on. */
export function eventLocalDates(ev) {
  if (!ev) return [];
  if (ev.allDay) {
    if (!ev.startDate) return [];
    const last = ev.endDate && ev.endDate > ev.startDate ? addDays(ev.endDate, -1) : ev.startDate;
    return datesBetween(ev.startDate, last);
  }
  const start = new Date(ev.start);
  const end = new Date(Math.max(Date.parse(ev.end) || 0, start.getTime()));
  if (Number.isNaN(start.getTime())) return [];
  // An event ending exactly at midnight doesn't appear on the next day.
  const lastInstant = end.getTime() > start.getTime() ? new Date(end.getTime() - 1) : start;
  return datesBetween(localYmd(start), localYmd(lastInstant));
}

/** Group events by the local dates they appear on, for the given dates. */
export function eventsByLocalDate(events, dates) {
  const out = Object.fromEntries(dates.map((d) => [d, []]));
  (events || []).forEach((ev) => {
    eventLocalDates(ev).forEach((d) => { if (out[d]) out[d].push(ev); });
  });
  return out;
}

function timeRange(start, end) {
  return `${formatMinutes(start)} – ${end >= DAY_MINUTES ? '12:00am' : formatMinutes(end)}`;
}

/** Calendar item for an event on one local date. */
export function googleItem(ev, date) {
  const base = {
    key: `g|${ev.id}|${date}`,
    google: true,
    text: ev.summary || '(No title)',
    color: ev.color || '#039be5',
    listTitle: 'Google Calendar',
    complete: false,
    htmlLink: ev.htmlLink || null,
    location: ev.location || null,
  };
  if (ev.allDay || isLong(ev)) {
    return { ...base, allDay: true, start: null, end: null, timeLabel: '', title: `${base.text} (all day)${base.location ? ` · ${base.location}` : ''}` };
  }
  const s = new Date(ev.start);
  const e = new Date(ev.end);
  const start = localYmd(s) === date ? minutesOf(s) : 0;
  const end = localYmd(e) === date ? minutesOf(e) : DAY_MINUTES;
  const shownEnd = Math.min(DAY_MINUTES, Math.max(end, start + MIN_TIMED_MINUTES));
  return {
    ...base,
    allDay: false,
    start,
    end: shownEnd,
    timeLabel: formatMinutes(start),
    rangeLabel: timeRange(start, Math.max(end, start)),
    title: `${timeRange(start, Math.max(end, start))} ${base.text}${base.location ? ` · ${base.location}` : ''}`,
  };
}

/** date -> Google items (all-day first, then by start time) for the given dates. */
export function googleItemsByDate(events, dates) {
  const grouped = eventsByLocalDate(events, dates);
  return Object.fromEntries(Object.entries(grouped).map(([date, evs]) => [
    date, sortItems(evs.map((ev) => googleItem(ev, date))),
  ]));
}

/** Same order as itemsByDate: untimed first, then by start time, then by text. */
export function sortItems(items) {
  return items.sort((a, b) => (a.start ?? -1) - (b.start ?? -1) || a.text.localeCompare(b.text));
}

/** Tasks and Google items of one day together, in calendar order. */
export function mergeDayItems(tasks, google) {
  if (!google || !google.length) return tasks || [];
  return sortItems([...(tasks || []), ...google]);
}

/** '#rrggbb' -> 'rgba(r, g, b, a)' (other colour strings are returned unchanged). */
export function withAlpha(color, alpha) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(color || '').trim());
  if (!m) return color;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/** Inline style for a Google item block (week/day views): tinted fill, solid left edge. */
export function googleBlockStyle(color) {
  return {
    backgroundColor: withAlpha(color, 0.3),
    borderLeft: `3px solid ${color}`,
  };
}
