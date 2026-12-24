// T-051: read a start time, a time range and a duration out of a quick-add line.
//
//   parseQuickAdd('Gym 6pm 45m')      -> { text: 'Gym', startTime: '6:00pm', endTime: '6:45pm', minutes: 45, chips: [...] }
//   parseQuickAdd('Standup 9:30-10')  -> { text: 'Standup', startTime: '9:30am', endTime: '10:00am', minutes: 30, ... }
//   parseQuickAdd('Read 3 chapters')  -> { text: 'Read 3 chapters', startTime: null, endTime: null, minutes: null, chips: [] }
//
// Times are returned in the app's item format ('h:mmam', lowercase, no space). A bare number is
// only a time when it has am/pm, a colon, or "at"/"@" in front of it, so ordinary numbers in a
// title stay where they are. Without am/pm, 1-6 o'clock means the afternoon, 7-12 the morning/noon
// and 13-23 a 24-hour clock. If removing the matches would leave no title, nothing is parsed.

const MAX_MINUTES = 24 * 60;

// one clock time: 9 | 9:30 | 9pm | 9:30 pm | 9 a.m. | 21:30
const TIME = '(\\d{1,2})(?::([0-5]\\d))?\\s?(am|pm|a\\.m\\.|p\\.m\\.)?';

const RANGE_RE = new RegExp(`(?:^|\\s)(?:(?:at|from)\\s+|@\\s?)?${TIME}\\s?(?:-|–|—|to)\\s?${TIME}(?=\\s|$|[,.;!?])`, 'i');
const TIME_RE = new RegExp(`(?:^|\\s)(at\\s+|@\\s?)?${TIME}(?=\\s|$|[,.;!?])`, 'gi');
// 1h30m | 1h 30m | 1.5h | 45m | 45 min | 2 hours | 90 mins (optionally after "for")
const DURATION_RE = /(?:^|\s)(?:for\s+)?(?:(\d+(?:\.\d+)?)\s?(?:h|hr|hrs|hour|hours)(?:\s?(\d{1,2})\s?(?:m|min|mins|minute|minutes))?|(\d{1,4})\s?(?:m|min|mins|minute|minutes))(?=\s|$|[,.;!?])/i;

function meridiem(raw) {
  if (!raw) return null;
  return raw.toLowerCase().startsWith('p') ? 'pm' : 'am';
}

/** Minutes after midnight, or null if not a valid clock time. `hint` is the meridiem to assume. */
function toMinutes(h, m, mer, hint = null) {
  let hour = Number(h);
  const min = m ? Number(m) : 0;
  if (!Number.isInteger(hour) || hour > 23 || min > 59) return null;
  const merid = mer || hint;
  if (merid) {
    if (hour < 1 || hour > 12) return null;
    if (merid === 'pm' && hour !== 12) hour += 12;
    if (merid === 'am' && hour === 12) hour = 0;
  } else if (hour >= 1 && hour <= 6) {
    hour += 12; // no am/pm: 1-6 is the afternoon ("at 3", "1:30"), 7-11 the morning, 13-23 a 24 h clock
  }
  return hour * 60 + min;
}

/** 'h:mmam' for minutes after midnight (wraps past midnight). */
export function formatTime(totalMinutes) {
  const t = ((Math.round(totalMinutes) % MAX_MINUTES) + MAX_MINUTES) % MAX_MINUTES;
  const h24 = Math.floor(t / 60);
  const mm = String(t % 60).padStart(2, '0');
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${mm}${h24 < 12 ? 'am' : 'pm'}`;
}

function durationLabel(minutes) {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

function cut(text, match) {
  const start = match.index;
  return `${text.slice(0, start)} ${text.slice(start + match[0].length)}`;
}

function tidy(text) {
  return text.replace(/\s+/g, ' ').replace(/\s+([,.;!?])/g, '$1').replace(/^[\s,;:–—-]+|[\s,;:–—-]+$/g, '').trim();
}

/**
 * Parse a quick-add line.
 * @param {string} input
 * @returns {{ text: string, startTime: string|null, endTime: string|null, minutes: number|null,
 *             chips: Array<{ kind: 'time'|'range'|'duration', label: string }> }}
 */
export function parseQuickAdd(input) {
  const original = String(input || '').trim();
  const none = { text: original, startTime: null, endTime: null, minutes: null, chips: [] };
  if (!original) return none;

  let rest = original;
  let start = null;
  let end = null;
  let minutes = null;
  const chips = [];

  // 1. a range ("9-10am", "9:30–10:15", "2pm to 3pm"); one side needs am/pm or a colon
  const range = RANGE_RE.exec(rest);
  if (range) {
    const [, h1, m1, r1, h2, m2, r2] = range;
    const mer1 = meridiem(r1);
    const mer2 = meridiem(r2);
    if (mer1 || mer2 || m1 || m2) {
      const e = toMinutes(h2, m2, mer2, mer1);
      let s = toMinutes(h1, m1, mer1, mer2);
      // "11-1pm": inheriting pm would put the start after the end, so it's 11am
      if (s !== null && e !== null && !mer1 && mer2 && s > e) s = toMinutes(h1, m1, mer2 === 'pm' ? 'am' : 'pm');
      if (s !== null && e !== null && e > s) {
        start = s;
        end = e;
        minutes = e - s;
        rest = cut(rest, range);
        chips.push({ kind: 'range', label: `${formatTime(s)}–${formatTime(e)}` });
      }
    }
  }

  // 2. a duration ("45m", "1h30m", "for 2 hours"), unless a range already set it
  if (minutes === null) {
    const d = DURATION_RE.exec(rest);
    if (d) {
      const total = d[3] !== undefined
        ? Number(d[3])
        : Math.round(Number(d[1]) * 60 + (d[2] ? Number(d[2]) : 0));
      if (total >= 1 && total <= MAX_MINUTES) {
        minutes = total;
        rest = cut(rest, d);
        chips.push({ kind: 'duration', label: durationLabel(total) });
      }
    }
  }

  // 3. a start time ("6pm", "18:30", "at 9", "@9"), unless a range already set it
  if (start === null) {
    TIME_RE.lastIndex = 0;
    let t;
    while ((t = TIME_RE.exec(rest)) !== null) {
      const [, at, h, m, r] = t;
      if (!(at || m || r)) continue; // a bare number is not a time
      const s = toMinutes(h, m, meridiem(r));
      if (s === null) continue;
      start = s;
      rest = cut(rest, t);
      chips.unshift({ kind: 'time', label: formatTime(s) });
      break;
    }
  }

  const text = tidy(rest);
  if (!text || (start === null && minutes === null)) return none;
  if (start !== null && end === null && minutes !== null) end = start + minutes;

  return {
    text,
    startTime: start === null ? null : formatTime(start),
    endTime: end === null ? null : formatTime(end),
    minutes,
    chips,
  };
}
