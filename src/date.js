

export function getTodayDate() {
    const today = new Date();
    const year = today.getFullYear();
    const month = (today.getMonth() + 1).toString().padStart(2, "0");
    const day = today.getDate().toString().padStart(2, "0");
    return `${year}-${month}-${day}`; // Format: YYYY-MM-DD
  }

  export function incrementDate(dateString) {
    let date;

    // Check if dateString is null or undefined, use current date if so
    if (!dateString) {
      date = new Date(this.getCurrentDate()); // Convert the current date string to a Date object
    } else {
      date = new Date(dateString); // Convert the provided dateString to a Date object
    }

    date.setDate(date.getDate() + 1); // Increment the date by 1
    return date.toISOString().split('T')[0]; // Return the incremented date as a string in YYYY-MM-DD format
  }

  export function decrementDate(dateString) {
    let date;

    // Check if dateString is null or undefined, use current date if so
    if (!dateString) {
      date = new Date(this.getCurrentDate()); // Convert the current date string to a Date object
    } else {
      date = new Date(dateString); // Convert the provided dateString to a Date object
    }

    date.setDate(date.getDate() - 1); // Increment the date by 1
    return date.toISOString().split('T')[0]; // Return the incremented date as a string in YYYY-MM-DD format
  }

  export function normalizeDate(datetimeString) {
    // Create a Date object from the MySQL DATETIME string
    const date = new Date(datetimeString);
  
    // Extract year, month, and day and format them as YYYY-MM-DD
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');  // Month is 0-indexed, so +1
    const day = String(date.getDate()).padStart(2, '0');
  
    // Return the formatted date
    return `${year}-${month}-${day}`;
  }
  
// ── Calendar range helpers (YYYY-MM-DD strings, timezone-safe) ──────────────

function parseYmd(ymd) {
  const [y, m, d] = String(ymd).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function formatYmd(date) {
  return date.toISOString().slice(0, 10);
}

/** ymd + n days */
export function addDays(ymd, n) {
  const d = parseYmd(ymd);
  d.setUTCDate(d.getUTCDate() + n);
  return formatYmd(d);
}

/** ymd + n months, clamped to the last day of the target month */
export function addMonths(ymd, n) {
  const d = parseYmd(ymd);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + n);
  const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, lastDay));
  return formatYmd(d);
}

/** Monday of the week containing ymd (weeks start on Monday, like DaysOfTheWeek) */
export function startOfWeek(ymd) {
  const d = parseYmd(ymd);
  const offset = (d.getUTCDay() + 6) % 7; // Mon=0 … Sun=6
  return addDays(ymd, -offset);
}

/** The 7 dates (Mon–Sun) of the week containing ymd */
export function weekDates(ymd) {
  const start = startOfWeek(ymd);
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

/** 42 dates (6 Monday-start weeks) covering the month of ymd, for a month grid */
export function monthGridDates(ymd) {
  const first = ymd.slice(0, 8) + '01';
  const start = startOfWeek(first);
  return Array.from({ length: 42 }, (_, i) => addDays(start, i));
}

/** Day-of-week short name and day number, e.g. { weekday: 'Mon', day: 7, month: 'Dec' } */
export function describeDate(ymd) {
  const d = parseYmd(ymd);
  return {
    weekday: d.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }),
    day: d.getUTCDate(),
    month: d.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' }),
    monthLong: d.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }),
  };
}

/** 'h:mmam' / 'h:mm am' / 'H:mm' → minutes after midnight, or null if not a time */
export function timeToMinutes(time) {
  if (!time) return null;
  const m = String(time).trim().match(/^(\d{1,2}):(\d{2})\s*(am|pm)?$/i);
  if (!m) return null;
  let h = parseInt(m[1], 10);
  const min = parseInt(m[2], 10);
  const period = m[3] && m[3].toLowerCase();
  if (period === 'pm' && h !== 12) h += 12;
  if (period === 'am' && h === 12) h = 0;
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

/** A short date range, e.g. '28 Dec – 3 Jan' (the month is left out of the first date when both share it: '7 – 13 Dec') */
export function formatDateRange(startYmd, endYmd) {
  const a = describeDate(startYmd);
  const b = describeDate(endYmd);
  const first = a.month === b.month ? `${a.day}` : `${a.day} ${a.month}`;
  return `${first} – ${b.day} ${b.month}`;
}
