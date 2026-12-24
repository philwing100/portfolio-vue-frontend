// T-034: unit tests (Node only, no browser) for src/toast.js, the app-wide toast store:
// stacking limit, timeout, pause/resume, dismiss by id, actions and close reasons.
const { test, expect } = require('@playwright/test');
const { createToastStore, MAX_TOASTS, DEFAULT_TIMEOUT_MS } = require('../src/toast.js');

// Node-only: run once, in the desktop project (isMobile is a config option, no browser is started).
test.skip(({ isMobile }) => isMobile, 'Node-only unit tests run once');

/** A store with a fake clock: `advance(ms)` runs the timers that are due. */
function setup() {
  let t = 0;
  let nextTimer = 1;
  const timers = new Map(); // id -> { at, fn }
  const store = createToastStore({
    now: () => t,
    setTimeout: (fn, ms) => { const id = nextTimer++; timers.set(id, { at: t + ms, fn }); return id; },
    clearTimeout: (id) => { timers.delete(id); },
  });
  const advance = (ms) => {
    const end = t + ms;
    for (;;) {
      const due = [...timers.entries()].filter(([, x]) => x.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      timers.delete(due[0]);
      t = due[1].at;
      due[1].fn();
    }
    t = end;
  };
  const messages = () => store.state.toasts.map((x) => x.message);
  return { store, advance, timers, messages };
}

test('showToast returns an id and adds the toast; defaults: no action, 6 s', () => {
  const { store, advance, messages } = setup();
  const id = store.showToast({ message: 'Saved' });
  expect(typeof id).toBe('number');
  expect(store.state.toasts).toEqual([{ id, message: 'Saved', actionLabel: '', paused: false }]);
  expect(DEFAULT_TIMEOUT_MS).toBe(6000);
  advance(5999);
  expect(messages()).toEqual(['Saved']);
  advance(1);
  expect(messages()).toEqual([]);
});

test('timeout: each toast closes after its own timeoutMs, with reason "timeout"', () => {
  const { store, advance, messages } = setup();
  const closed = [];
  store.showToast({ message: 'short', timeoutMs: 1000, onClose: (r) => closed.push(['short', r]) });
  store.showToast({ message: 'long', timeoutMs: 3000, onClose: (r) => closed.push(['long', r]) });
  advance(1000);
  expect(messages()).toEqual(['long']);
  advance(2000);
  expect(messages()).toEqual([]);
  expect(closed).toEqual([['short', 'timeout'], ['long', 'timeout']]);
});

test('timeoutMs 0 keeps the toast until it is dismissed', () => {
  const { store, advance, messages, timers } = setup();
  const id = store.showToast({ message: 'sticky', timeoutMs: 0 });
  advance(60_000);
  expect(messages()).toEqual(['sticky']);
  expect(timers.size).toBe(0);
  expect(store.dismissToast(id)).toBe(true);
  expect(messages()).toEqual([]);
});

test(`stacking: at most ${MAX_TOASTS}; the newest replaces the oldest (reason "replaced", no action)`, () => {
  const { store, advance, messages, timers } = setup();
  expect(MAX_TOASTS).toBe(3);
  const reasons = {};
  const actions = [];
  ['a', 'b', 'c', 'd', 'e'].forEach((m) => store.showToast({
    message: m, actionLabel: 'Undo', onAction: () => actions.push(m), onClose: (r) => { reasons[m] = r; },
  }));
  expect(messages()).toEqual(['c', 'd', 'e']);
  expect(reasons).toEqual({ a: 'replaced', b: 'replaced' });
  expect(actions).toEqual([]);
  expect(timers.size).toBe(3); // the replaced toasts' timers are gone
  advance(6000);
  expect(messages()).toEqual([]);
});

test('pause stops the timer and resume continues with the time that was left', () => {
  const { store, advance, messages } = setup();
  const id = store.showToast({ message: 'hold me', timeoutMs: 6000 });
  advance(4000);
  store.pauseToast(id);
  expect(store.state.toasts[0].paused).toBe(true);
  advance(60_000);
  expect(messages()).toEqual(['hold me']);
  store.pauseToast(id); // pausing twice changes nothing
  store.resumeToast(id);
  expect(store.state.toasts[0].paused).toBe(false);
  advance(1999);
  expect(messages()).toEqual(['hold me']);
  advance(1);
  expect(messages()).toEqual([]);
  // unknown / closed ids are ignored
  expect(() => { store.pauseToast(id); store.resumeToast(id); store.pauseToast(999); }).not.toThrow();
});

test('resume without pause does not restart the timer', () => {
  const { store, advance, messages } = setup();
  const id = store.showToast({ message: 'x', timeoutMs: 1000 });
  advance(600);
  store.resumeToast(id);
  advance(400);
  expect(messages()).toEqual([]);
});

test('dismiss by id closes only that toast, without its action; a second dismiss returns false', () => {
  const { store, messages } = setup();
  const actions = [];
  const reasons = [];
  const a = store.showToast({ message: 'a', actionLabel: 'Undo', onAction: () => actions.push('a'), onClose: (r) => reasons.push(r) });
  store.showToast({ message: 'b' });
  const c = store.showToast({ message: 'c' });
  expect(store.dismissToast(a)).toBe(true);
  expect(messages()).toEqual(['b', 'c']);
  expect(actions).toEqual([]);
  expect(reasons).toEqual(['dismiss']);
  expect(store.dismissToast(a)).toBe(false);
  expect(store.dismissToast(12345)).toBe(false);
  expect(store.dismissNewestToast()).toBe(c);
  expect(messages()).toEqual(['b']);
  store.clearToasts();
  expect(messages()).toEqual([]);
  expect(store.dismissNewestToast()).toBe(null);
});

test('triggerToastAction runs the action once and closes the toast (reason "action")', () => {
  const { store, advance, messages } = setup();
  let runs = 0;
  const reasons = [];
  const id = store.showToast({ message: 'Task deleted', actionLabel: 'Undo', onAction: () => { runs += 1; }, onClose: (r) => reasons.push(r) });
  expect(store.triggerToastAction(id)).toBe(true);
  expect(store.triggerToastAction(id)).toBe(false);
  advance(10_000);
  expect(runs).toBe(1);
  expect(reasons).toEqual(['action']);
  expect(messages()).toEqual([]);
});

test('an action can show a new toast; a throwing action or onClose does not break the store', () => {
  const { store, messages } = setup();
  const warn = console.warn;
  console.warn = () => {};
  try {
    const id = store.showToast({ message: 'first', actionLabel: 'Undo', onAction: () => store.showToast({ message: 'restored' }) });
    store.triggerToastAction(id);
    expect(messages()).toEqual(['restored']);
    const bad = store.showToast({ message: 'bad', actionLabel: 'Go', onAction: () => { throw new Error('boom'); }, onClose: () => { throw new Error('boom'); } });
    expect(store.triggerToastAction(bad)).toBe(true);
    expect(messages()).toEqual(['restored']);
  } finally {
    console.warn = warn;
  }
});

test('the state is reactive (Vue) so the host re-renders', () => {
  const { isReactive } = require('vue');
  const { store } = setup();
  expect(isReactive(store.state)).toBe(true);
});
