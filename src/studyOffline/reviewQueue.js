/**
 * Persistent queue of flashcard reviews (T-019).
 *
 * Every review a signed-in user makes is written here first (localStorage key
 * `study-review-queue`), then sent to the backend in order. An entry leaves the queue only when
 * the server has accepted it (applied / duplicate) or says it can never be applied (skipped: the
 * card was deleted; rejected: e.g. older than 30 days). Network errors and server errors keep
 * the queue for the next try.
 *
 * Each entry has a UUID made on this device, so sending it twice (a retry after a lost response,
 * two tabs flushing at once) is applied once by the server.
 *
 * No '@/...' imports: the API calls, user and storage are injected, so this module also runs in
 * Node unit tests (e2e/review-queue-unit.spec.js). The app wiring is in ./reviewSync.js.
 */

export const QUEUE_KEY = 'study-review-queue';

// Frontend rating 0-3 (Again/Hard/Good/Easy) → backend SM-2 grade; same as src/api/flashcards.js.
export const GRADE_MAP = [1, 3, 4, 5];

export function makeUuid() {
  const c = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  // Fallback for non-secure origins (e.g. the dev server opened by LAN IP on a phone).
  const b = new Uint8Array(16);
  if (c && typeof c.getRandomValues === 'function') c.getRandomValues(b);
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Statuses after which an entry leaves the queue. */
const DONE = new Set(['applied', 'duplicate', 'skipped', 'rejected']);

/**
 * Classify an error thrown by an API call (axios-shaped: err.response?.status / .data).
 * 'offline' (no response), 'auth' (401/403), 'unsupported' (batch endpoint missing or its
 * migration not applied: use the legacy endpoint), 'error' (anything else; retry later).
 */
export function classifyError(err) {
  const res = err && err.response;
  if (!res) return 'offline';
  if (res.status === 401 || res.status === 403) return 'auth';
  if (res.status === 404 || (res.status === 503 && res.data && res.data.code === 'migration_required')) return 'unsupported';
  return 'error';
}

/**
 * @param {object} opts
 * @param {Storage} [opts.storage]         localStorage-like (getItem/setItem)
 * @param {(entries) => Promise<Array>} opts.send   POST /flashcards/reviews; resolves to the results array
 * @param {(entry) => Promise<object>} [opts.sendLegacy]  POST /cards/:id/review { grade } (old backends)
 * @param {() => (string|number|null)} opts.getUserId   current user; null = signed out (nothing is sent)
 * @param {() => Date} [opts.now]
 * @param {() => string} [opts.uuid]
 * @param {number} [opts.chunkSize]         entries per batch request (backend max 200)
 */
export function createReviewQueue({
  storage = typeof localStorage !== 'undefined' ? localStorage : null,
  send,
  sendLegacy = null,
  getUserId,
  now = () => new Date(),
  uuid = makeUuid,
  chunkSize = 50,
} = {}) {
  const listeners = new Set();
  let memory = [];          // the queue when storage is missing, or after a write failed (full)
  let storageFailed = false;
  let running = null;
  let again = false;

  function read() {
    if (!storage || storageFailed) return memory.slice();
    try {
      const raw = JSON.parse(storage.getItem(QUEUE_KEY) || '[]');
      return Array.isArray(raw) ? raw.filter((e) => e && e.id && e.cardId != null) : [];
    } catch {
      return [];
    }
  }

  function write(entries) {
    memory = entries.slice();
    if (!storage) return true;
    try {
      if (entries.length) storage.setItem(QUEUE_KEY, JSON.stringify(entries));
      else if (typeof storage.removeItem === 'function') storage.removeItem(QUEUE_KEY);
      else storage.setItem(QUEUE_KEY, '[]');
      storageFailed = false;
      return true;
    } catch (err) {
      // Keep going from memory so this session still syncs; the review is lost only if the
      // page closes before the queue is sent.
      console.warn('Review queue could not be saved:', err);
      storageFailed = true;
      return false;
    }
  }

  const notify = (event) => listeners.forEach((fn) => { try { fn(event); } catch (e) { console.warn(e); } });

  const mine = (entries, userId) => entries.filter((e) => String(e.userId) === String(userId));

  /** Add a review. Returns the stored entry. */
  function enqueue({ cardId, setId = null, rating, contentHash = null }) {
    const entry = {
      id: uuid(),
      userId: getUserId(),
      cardId,
      setId,
      rating,
      grade: GRADE_MAP[rating],
      reviewedAt: now().toISOString(),
      contentHash: contentHash || null,
    };
    // Re-read first: another tab may have changed the queue since we last looked.
    const saved = write([...read(), entry]);
    notify({ type: 'enqueued', entry, saved });
    return entry;
  }

  /** Remove entries by id, keeping anything another tab added meanwhile. */
  function removeIds(ids) {
    if (!ids.size) return;
    write(read().filter((e) => !ids.has(e.id)));
  }

  /** Pending entries of the current user (or of `userId`), oldest first. */
  function pending(userId = getUserId()) {
    return userId == null ? [] : mine(read(), userId);
  }

  async function sendLegacyAll(entries, summary) {
    for (const entry of entries) {
      try {
        // eslint-disable-next-line no-await-in-loop
        const data = await sendLegacy(entry);
        summary.results.push({ id: entry.id, card_id: entry.cardId, status: 'applied', state: data || null, legacy: true });
        removeIds(new Set([entry.id]));
      } catch (err) {
        const kind = classifyError(err);
        if (kind === 'unsupported') { // 404 from the legacy route: the card is gone
          summary.results.push({ id: entry.id, card_id: entry.cardId, status: 'skipped', reason: 'card_not_found', legacy: true });
          removeIds(new Set([entry.id]));
          continue;
        }
        summary.status = kind;
        summary.error = err;
        return false;
      }
    }
    return true;
  }

  async function runFlush() {
    const userId = getUserId();
    const summary = { status: 'ok', results: [], sent: 0, dropped: 0, remaining: 0, error: null };
    if (userId == null) {
      summary.status = 'signed-out';
      summary.remaining = 0;
      return summary;
    }
    let queue = pending(userId);
    if (!queue.length) { summary.status = 'idle'; return summary; }

    notify({ type: 'sync-start', count: queue.length });
    while (queue.length) {
      const chunk = queue.slice(0, chunkSize);
      let results;
      try {
        // eslint-disable-next-line no-await-in-loop
        results = await send(chunk);
      } catch (err) {
        const kind = classifyError(err);
        if (kind === 'unsupported' && sendLegacy) {
          // eslint-disable-next-line no-await-in-loop
          const ok = await sendLegacyAll(chunk, summary);
          if (!ok) break;
          queue = pending(userId);
          continue;
        }
        summary.status = kind;
        summary.error = err;
        break;
      }
      const byId = new Map((Array.isArray(results) ? results : []).map((r) => [r.id, r]));
      const done = new Set();
      for (const entry of chunk) {
        const r = byId.get(entry.id);
        if (r && DONE.has(r.status)) {
          done.add(entry.id);
          summary.results.push({ ...r, setId: entry.setId, cardId: entry.cardId });
        }
      }
      removeIds(done);
      if (done.size < chunk.length) { // the server didn't answer for some entries: try again later
        summary.status = 'error';
        break;
      }
      queue = pending(userId);
    }
    summary.sent = summary.results.filter((r) => r.status === 'applied' || r.status === 'duplicate').length;
    summary.dropped = summary.results.filter((r) => r.status === 'skipped' || r.status === 'rejected').length;
    summary.remaining = pending(userId).length;
    notify({ type: 'sync-end', summary });
    return summary;
  }

  /**
   * Send everything pending, in order. Only one flush runs at a time; a call during a flush
   * makes it run once more afterwards (to pick up reviews added meanwhile) and resolves with
   * that run's summary.
   */
  function flush() {
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      let summary;
      try {
        do {
          again = false;
          // eslint-disable-next-line no-await-in-loop
          const s = await runFlush();
          summary = summary && s.status === 'idle' ? summary : mergeSummaries(summary, s);
        } while (again && summary.status === 'ok');
      } finally {
        running = null;
      }
      return summary;
    })();
    return running;
  }

  function subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  return { enqueue, pending, flush, subscribe, isFlushing: () => !!running, read };
}

function mergeSummaries(a, b) {
  if (!a) return b;
  return {
    ...b,
    results: [...a.results, ...b.results],
    sent: a.sent + b.sent,
    dropped: a.dropped + b.dropped,
  };
}

/**
 * Apply pending entries (oldest first) onto a list of cards with a local SM-2 function, so a
 * deck fetched from a server that hasn't received them yet shows the reviews already made.
 * `review(anki, rating)` is src/anki.js reviewCard. Returns new card objects.
 */
export function applyPendingToCards(cards, entries, review) {
  const byCard = new Map();
  for (const e of entries) {
    if (!byCard.has(String(e.cardId))) byCard.set(String(e.cardId), []);
    byCard.get(String(e.cardId)).push(e);
  }
  return cards.map((c) => {
    const list = byCard.get(String(c.id));
    if (!list) return c;
    let anki = c.anki;
    for (const e of list) anki = review(anki, e.rating);
    return { ...c, anki };
  });
}
