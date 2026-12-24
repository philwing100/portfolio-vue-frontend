// Board search and quick filters (T-059): the filter state of the Board page, kept per tab in
// sessionStorage ('board:filters') so it survives changing the day, switching Board/Backlog and a
// reload. Filtering only hides cards/rows; it never changes data.
// No imports: Node-testable.

export const FILTERS_STORAGE_KEY = 'board:filters';

/** No filter on. `list` '' = all lists. */
export function emptyFilters() {
  return { search: '', hasNotes: false, missed: false, hideDone: false, list: '' };
}

/** Filters from sessionStorage (missing or damaged -> none). */
export function loadFilters(storage = globalThis.sessionStorage) {
  try {
    const raw = JSON.parse((storage && storage.getItem(FILTERS_STORAGE_KEY)) || 'null');
    const base = emptyFilters();
    if (!raw || typeof raw !== 'object') return base;
    return {
      search: typeof raw.search === 'string' ? raw.search : '',
      hasNotes: raw.hasNotes === true,
      missed: raw.missed === true,
      hideDone: raw.hideDone === true,
      list: typeof raw.list === 'string' ? raw.list : '',
    };
  } catch (e) {
    return emptyFilters();
  }
}

export function saveFilters(filters, storage = globalThis.sessionStorage) {
  try {
    if (storage) storage.setItem(FILTERS_STORAGE_KEY, JSON.stringify(filters));
  } catch (e) {
    // private mode / quota: filters just aren't kept
  }
}

/** Is any filter that applies to `view` ('board' | 'backlog') on? List and Hide done are Board-only. */
export function isFiltering(filters, view) {
  if (!filters) return false;
  if (filters.search.trim() || filters.hasNotes || filters.missed) return true;
  return view === 'board' && (filters.hideDone || !!filters.list);
}

/**
 * Does `task` match the filters for `view`? `task`: `{ text, description, attempts, listTitle, done }`
 * (a board card; a backlog row has no list and is never done).
 */
export function matchesFilters(filters, task, view) {
  const query = filters.search.trim().toLowerCase();
  if (query && !`${task.text || ''}\n${task.description || ''}`.toLowerCase().includes(query)) return false;
  if (filters.hasNotes && !String(task.description || '').trim()) return false;
  if (filters.missed && !(Number(task.attempts) > 0)) return false;
  if (view === 'board') {
    if (filters.hideDone && task.done) return false;
    if (filters.list && task.listTitle !== filters.list) return false;
  }
  return true;
}

/** A backlog item as a task for matchesFilters. */
export function backlogTask(item) {
  return { text: item.textString, description: item.description, attempts: item.attempts };
}

/**
 * The day's tasks as the board shows them (visible lists, rows with text), as tasks for
 * matchesFilters; used for the "3 of 8 tasks" count. Mirrors KanbanBoard's columns.
 */
export function dayTasks(lists) {
  return (lists || []).flatMap((list) => {
    if (!list || list.visible === false) return [];
    return (list.items || [])
      .filter((item) => item && String(item.textString || '').trim())
      .map((item) => ({
        text: item.textString,
        description: item.description,
        attempts: item.attempts,
        listTitle: list.title || '',
        done: !!item.complete,
      }));
  });
}

/** The titles of the day's visible lists, in order, without repeats (the List filter's choices). */
export function dayListTitles(lists) {
  const titles = (lists || [])
    .filter((list) => list && list.visible !== false && String(list.title || '').trim())
    .map((list) => list.title);
  return [...new Set(titles)];
}

/** "3 of 8 tasks". */
export function countText(shown, total) {
  return `${shown} of ${total} ${total === 1 ? 'task' : 'tasks'}`;
}
