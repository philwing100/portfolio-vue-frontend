// T-053: the pages that have a day open right now (the Dashboard and the Board, through the
// dayLists mixin). Code outside those pages that adds a task to a day (the command menu) uses
// this to add it to the open page's own copy, which then saves it the normal way: writing the day
// behind the page's back would be overwritten by the page's next save.

const pages = new Set();

export function registerDayPage(vm) {
  pages.add(vm);
}

export function unregisterDayPage(vm) {
  pages.delete(vm);
}

/** Every mounted page with a day open. */
export function dayPages() {
  return [...pages].filter((vm) => !vm.dayListsUnmounted);
}

/** The mounted page whose open day is `date`, or null. */
export function openDayPage(date) {
  return dayPages().find((vm) => vm.currentDate === date) || null;
}
