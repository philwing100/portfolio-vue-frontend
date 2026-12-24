// T-053: what the command menu (GeneralComponents/CommandMenu.vue) can do: its list of commands
// and adding a task to any day.

import { addItemToLists, appendItemToDay } from './backlog.js';
import { dayPages, openDayPage } from './openDayPages.js';

/**
 * The commands, in display order. `to` is a route location; `group` the heading they are listed
 * under. Dashboard views and dates go through the Dashboard's `?view=` / `?date=` query.
 */
export const COMMANDS = [
  { key: 'go-dashboard', group: 'Go to', label: 'Dashboard', icon: 'house', keywords: 'home day list tasks', to: { path: '/' } },
  { key: 'go-board', group: 'Go to', label: 'Board', icon: 'table-columns', keywords: 'kanban agile backlog', to: { path: '/board' } },
  { key: 'go-streaks', group: 'Go to', label: 'Streaks', icon: 'fire', keywords: 'habits', to: { path: '/Streaks' } },
  { key: 'go-study', group: 'Go to', label: 'Study', icon: 'book-open', keywords: 'flashcards decks anki', to: { path: '/study' } },
  { key: 'go-stats', group: 'Go to', label: 'Stats', icon: 'chart-line', keywords: 'life calendar statistics', to: { path: '/Stats' } },
  { key: 'go-settings', group: 'Go to', label: 'Settings', icon: 'gear', keywords: 'theme colours colors preferences google calendar backup', to: { path: '/settings' } },
  { key: 'go-about', group: 'Go to', label: 'About Me', icon: 'user', keywords: 'portfolio', to: { path: '/about-me' } },
  { key: 'view-today', group: 'Dashboard', label: 'Today', icon: 'calendar-day', keywords: 'now', to: { path: '/', query: { date: 'today', view: 'day' } } },
  { key: 'view-day', group: 'Dashboard', label: 'Day view', icon: 'calendar-day', keywords: 'switch calendar', to: { path: '/', query: { view: 'day' } } },
  { key: 'view-week', group: 'Dashboard', label: 'Week view', icon: 'calendar-week', keywords: 'switch calendar', to: { path: '/', query: { view: 'week' } } },
  { key: 'view-month', group: 'Dashboard', label: 'Month view', icon: 'calendar', keywords: 'switch calendar', to: { path: '/', query: { view: 'month' } } },
  { key: 'new-recurring', group: 'Create', label: 'New recurring task', icon: 'repeat', keywords: 'repeat rule habit settings', to: { path: '/settings', query: { new: 'recurring' } } },
];

/** A week/month view showing `date` gets the day's new lists too. */
function refreshRanges(date, lists) {
  dayPages().forEach((vm) => {
    if (vm.rangeLists && Array.isArray(vm.rangeDates) && vm.rangeDates.includes(date)) {
      vm.rangeLists = { ...vm.rangeLists, [date]: vm.normalizeLists(lists) };
    }
  });
}

/**
 * Add `item` (a day item, see newDayTask) to `date`. If a page has that day open, it goes into the
 * page's lists (after the day's load), which save it as usual; otherwise the day is loaded and
 * saved through appendItemToDay, like the backlog does. Throws if that day can't be loaded or
 * saved; then nothing has changed.
 */
export async function addTaskToDay(date, item, isAuthenticated) {
  const page = openDayPage(date);
  if (page) {
    await page.dayLoad;
    if (!page.dayListsUnmounted && page.currentDate === date) {
      page.dailyLists = addItemToLists(page.dailyLists, item);
      refreshRanges(date, page.dailyLists);
      return;
    }
  }
  const saved = await appendItemToDay(date, item, isAuthenticated);
  if (saved && Array.isArray(saved.lists)) refreshRanges(date, saved.lists);
}
