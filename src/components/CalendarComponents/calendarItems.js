// Shared helpers for the week and month calendar views (T-002).
import { timeToMinutes } from '../../date.js';
import { DEFAULT_ITEM_COLOR } from '@/theme';

/**
 * Turn per-day list objects into calendar items grouped by date.
 *
 * @param {Object<string, Array>} listsByDate  date -> lists (the dashboard's per-day `lists` arrays)
 * @param {string[]} dates                    the dates being shown
 * @returns {Object<string, Array>} date -> items sorted by start time (untimed items first)
 *
 * Items are placed by their own `scheduledDate` (falling back to the day they are stored under),
 * exactly like the day view, and only lists with `visible !== false` are included.
 */
export function itemsByDate(listsByDate, dates) {
  const wanted = new Set(dates);
  const out = Object.fromEntries(dates.map((d) => [d, []]));
  const seen = new Set();

  Object.entries(listsByDate || {}).forEach(([storedDate, lists]) => {
    (lists || []).forEach((list, listIndex) => {
      if (!list || list.visible === false) return;
      (list.items || []).forEach((item, itemIndex) => {
        if (!item || !item.textString) return;
        const date = item.scheduledDate || storedDate;
        if (!wanted.has(date)) return;
        const key = `${storedDate}|${listIndex}|${itemIndex}`;
        if (seen.has(key)) return;
        seen.add(key);

        const start = timeToMinutes(item.scheduledStartTime || item.scheduledTime);
        let end = timeToMinutes(item.scheduledEndTime || item.endingTime);
        if (start != null && (end == null || end <= start)) {
          end = Math.min(start + (Number(item.taskTimeEstimate) || 60), 24 * 60);
        }
        out[date].push({
          key,
          text: item.textString,
          color: item.color || list.color || DEFAULT_ITEM_COLOR,
          listTitle: list.title || '',
          complete: !!item.complete,
          start,
          end: start == null ? null : end,
          timeLabel: start == null ? '' : formatMinutes(start),
        });
      });
    });
  });

  Object.values(out).forEach((items) =>
    items.sort((a, b) => (a.start ?? -1) - (b.start ?? -1) || a.text.localeCompare(b.text))
  );
  return out;
}

/** Assign side-by-side lanes to overlapping timed items of one day. */
export function layoutLanes(items) {
  const timed = items.filter((i) => i.start != null).map((i) => ({ ...i }));
  const groups = [];
  let current = [];
  let groupEnd = -1;
  timed.forEach((item) => {
    if (current.length && item.start >= groupEnd) {
      groups.push(current);
      current = [];
      groupEnd = -1;
    }
    current.push(item);
    groupEnd = Math.max(groupEnd, item.end);
  });
  if (current.length) groups.push(current);

  groups.forEach((group) => {
    const laneEnds = [];
    group.forEach((item) => {
      let lane = laneEnds.findIndex((end) => end <= item.start);
      if (lane === -1) lane = laneEnds.length;
      laneEnds[lane] = item.end;
      item.lane = lane;
    });
    group.forEach((item) => { item.lanes = laneEnds.length; });
  });
  return timed;
}

export function formatMinutes(total) {
  const h = Math.floor(total / 60);
  const m = total % 60;
  const ampm = h >= 12 ? 'pm' : 'am';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')}${ampm}`;
}
