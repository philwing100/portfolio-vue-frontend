/**
 * App-wide toasts (T-034): short messages at the bottom of the screen, optionally with one
 * action button ("Task deleted · Undo"). Rendered by `components/GeneralComponents/ToastHost.vue`,
 * which App.vue mounts once.
 *
 *   import { showToast, dismissToast } from '@/toast.js';
 *   const id = showToast({ message: 'Task deleted', actionLabel: 'Undo', onAction: restore });
 *   dismissToast(id); // e.g. when the undo no longer makes sense (the day changed)
 *
 * - At most MAX_TOASTS (3) are shown; a new one pushes out the oldest.
 * - A toast closes after `timeoutMs` (default 6000). The host pauses its timer while it is
 *   hovered or focused (`pauseToast` / `resumeToast`).
 * - `onAction` runs once, when the action button is pressed (`triggerToastAction`); the toast
 *   closes. `onClose(reason)` runs once whenever a toast goes away, with reason
 *   'action' | 'timeout' | 'dismiss' | 'replaced'.
 * - Toasts live in memory only: they don't survive a reload.
 *
 * No '@/...' imports and the timers are injectable (`createToastStore`), so this module also
 * runs in Node unit tests (e2e/toast-unit.spec.js).
 */
import { reactive } from 'vue';

export const MAX_TOASTS = 3;
export const DEFAULT_TIMEOUT_MS = 6000;

/**
 * A toast store. The app uses the default one below; tests make their own with fake timers.
 * @param {{ setTimeout?: Function, clearTimeout?: Function, now?: () => number }} [deps]
 */
export function createToastStore(deps = {}) {
  const setTimer = deps.setTimeout || ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = deps.clearTimeout || ((t) => clearTimeout(t));
  const now = deps.now || (() => Date.now());

  // What the host renders: [{ id, message, actionLabel, paused }], oldest first.
  const state = reactive({ toasts: [] });
  // id -> { onAction, onClose, remaining, startedAt, timer } (kept out of the reactive state)
  const meta = new Map();
  let nextId = 1;

  function startTimer(id) {
    const m = meta.get(id);
    if (!m || m.timer || m.remaining === Infinity) return;
    m.startedAt = now();
    m.timer = setTimer(() => close(id, 'timeout'), Math.max(0, m.remaining));
  }

  function stopTimer(id) {
    const m = meta.get(id);
    if (!m || !m.timer) return;
    clearTimer(m.timer);
    m.timer = null;
    m.remaining = Math.max(0, m.remaining - (now() - m.startedAt));
  }

  function close(id, reason) {
    const index = state.toasts.findIndex((t) => t.id === id);
    if (index === -1) return false;
    state.toasts.splice(index, 1);
    const m = meta.get(id);
    meta.delete(id);
    if (m) {
      if (m.timer) clearTimer(m.timer);
      if (typeof m.onClose === 'function') {
        try { m.onClose(reason); } catch (e) { console.warn('toast onClose failed:', e); }
      }
    }
    return true;
  }

  /**
   * Show a toast. Returns its id.
   * @param {{ message: string, actionLabel?: string, onAction?: Function, onClose?: Function,
   *           timeoutMs?: number }} options  timeoutMs: 0 or Infinity = stays until dismissed
   */
  function showToast({ message, actionLabel = '', onAction = null, onClose = null, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
    const id = nextId++;
    const remaining = timeoutMs > 0 ? timeoutMs : Infinity;
    meta.set(id, { onAction, onClose, remaining, startedAt: 0, timer: null });
    state.toasts.push({ id, message: String(message || ''), actionLabel: actionLabel || '', paused: false });
    while (state.toasts.length > MAX_TOASTS) close(state.toasts[0].id, 'replaced');
    startTimer(id);
    return id;
  }

  /** Close a toast without running its action. Returns false if it was already gone. */
  function dismissToast(id) {
    return close(id, 'dismiss');
  }

  /** Close the newest toast (Escape). Returns its id, or null if none is shown. */
  function dismissNewestToast() {
    const last = state.toasts[state.toasts.length - 1];
    if (!last) return null;
    close(last.id, 'dismiss');
    return last.id;
  }

  /** Run a toast's action (once) and close it. Returns false if it was already gone. */
  function triggerToastAction(id) {
    const m = meta.get(id);
    if (!m) return false;
    const action = m.onAction;
    close(id, 'action');
    if (typeof action === 'function') {
      try { action(); } catch (e) { console.warn('toast action failed:', e); }
    }
    return true;
  }

  /** Stop a toast's timer (hover / focus). */
  function pauseToast(id) {
    const toast = state.toasts.find((t) => t.id === id);
    if (!toast || toast.paused) return;
    toast.paused = true;
    stopTimer(id);
  }

  /** Restart a paused toast's timer with the time it had left. */
  function resumeToast(id) {
    const toast = state.toasts.find((t) => t.id === id);
    if (!toast || !toast.paused) return;
    toast.paused = false;
    startTimer(id);
  }

  /** Close every toast (tests, logout). */
  function clearToasts() {
    [...state.toasts].forEach((t) => close(t.id, 'dismiss'));
  }

  return {
    state, showToast, dismissToast, dismissNewestToast, triggerToastAction, pauseToast, resumeToast, clearToasts,
  };
}

const store = createToastStore();

export const toastState = store.state;
export const {
  showToast, dismissToast, dismissNewestToast, triggerToastAction, pauseToast, resumeToast, clearToasts,
} = store;
