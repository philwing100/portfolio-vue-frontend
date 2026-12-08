// Stable ids for dashboard list items (T-010).
//
// Every dashboard item carries `itemId` (a UUID) stored in the day's list JSON like any other
// field. The Google Calendar export links each exported task to its Google event by this id,
// so it must survive edits, reordering, moving between days and saving/loading.
//   - new items get a fresh id (ListElement createNewItem, recurring instances),
//   - splitting an item: the part that keeps the original text keeps the id, the other part
//     gets a new one; merging two items keeps one of the two ids (see ListElement),
//   - items saved before ids existed are backfilled when the day is loaded (ensureItemIds).

function fallbackUuid() {
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(bytes);
  else for (let i = 0; i < 16; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  bytes[6] = (bytes[6] & 0x0f) | 0x40; // version 4
  bytes[8] = (bytes[8] & 0x3f) | 0x80; // variant
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** A new random item id (UUID v4). */
export function newItemId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return fallbackUuid(); // randomUUID needs a secure context
}

/**
 * Give every item of a day's lists an `itemId`, in place. Also repairs duplicates (e.g. an item
 * copied with its id): the first keeps the id, later copies get new ones.
 * @returns {boolean} whether anything was changed
 */
export function ensureItemIds(lists) {
  if (!Array.isArray(lists)) return false;
  const seen = new Set();
  let changed = false;
  lists.forEach((list) => {
    (list && Array.isArray(list.items) ? list.items : []).forEach((item) => {
      if (!item || typeof item !== 'object') return;
      if (!item.itemId || seen.has(item.itemId)) {
        item.itemId = newItemId();
        changed = true;
      }
      seen.add(item.itemId);
    });
  });
  return changed;
}
