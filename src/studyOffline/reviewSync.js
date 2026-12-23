/**
 * App wiring for offline study (T-019): the review queue (./reviewQueue.js) connected to the
 * flashcard API, the signed-in user and the kept decks (./offlineDecks.js), plus a reactive
 * `syncState` for the status indicator (StudySyncStatus.vue).
 *
 * The queue is sent: right after each review, when the browser comes back online, when the app
 * starts, when a study page opens, when the tab becomes visible again, and on a back-off timer
 * (5 s → 60 s) while reviews are waiting and the network is up. After reviews were sent (or the
 * connection came back) kept decks are refreshed from the server, once nothing is pending for them.
 */
import { reactive } from 'vue';
import store from '@/store';
import { reviewCard as localReview } from '@/anki';
import { flashcardApi, normalizeSet, normalizeAnkiResponse } from '@/api/flashcards';
import { createReviewQueue, applyPendingToCards, QUEUE_KEY } from './reviewQueue';
import { keptIndex, saveDeck, removeDeck, updateKeptCards, isKept } from './offlineDecks';

const RETRY_DELAYS = [5000, 15000, 30000, 60000];
const SYNCED_FLASH_MS = 4000;

export const syncState = reactive({
  online: typeof navigator === 'undefined' ? true : navigator.onLine !== false,
  pending: 0,          // reviews of the current user waiting to be sent
  syncing: false,
  lastError: null,     // 'offline' | 'error' | 'auth' | 'unsupported' | null
  lastSyncedAt: null,
  lastDropped: 0,      // reviews the server could never apply (deleted card, too old) in the last sync
  justSynced: false,   // true for a few seconds after the queue emptied
});

const currentUserId = () => {
  if (!store.state.isAuthenticated) return null;
  const u = store.state.user || {};
  return u.id ?? u.email ?? null;
};

export const reviewQueue = createReviewQueue({
  send: (entries) => flashcardApi.submitReviews(entries),
  sendLegacy: (entry) => flashcardApi.reviewCard(entry.cardId, entry.rating),
  getUserId: currentUserId,
});

const recount = () => { syncState.pending = reviewQueue.pending().length; };

/** A backend set (with cards) in the frontend shape, keeping each card's content_hash. */
export function deckFromBackend(raw) {
  const set = normalizeSet(raw);
  const hashes = new Map((raw.cards || []).map((c) => [String(c.card_id), c.content_hash || null]));
  set.cards = set.cards.map((c) => ({ ...c, contentHash: hashes.get(String(c.id)) ?? null }));
  return set;
}

/** Cards with this user's pending reviews applied locally (server copy may not have them yet). */
export function withPendingReviews(cards) {
  return applyPendingToCards(cards, reviewQueue.pending(), localReview);
}

// ── queueing ─────────────────────────────────────────────────────────────────

/**
 * Record a review: persisted first, the kept offline copy updated with local SM-2, then sent.
 * Returns the queue entry. Never throws for network problems.
 */
export function queueReview({ cardId, setId, rating, contentHash = null }) {
  const entry = reviewQueue.enqueue({ cardId, setId, rating, contentHash });
  recount();
  syncState.justSynced = false;
  if (setId != null && isKept(setId)) {
    updateKeptCards(setId, [cardId], (c) => ({ ...c, anki: localReview(c.anki, rating) }))
      .catch((err) => console.warn('Offline copy not updated:', err));
  }
  flushReviews({ reason: 'review' });
  return entry;
}

// ── sending ──────────────────────────────────────────────────────────────────

let retryTimer = null;
let retryStep = 0;
let syncedTimer = null;

function scheduleRetry() {
  clearTimeout(retryTimer);
  if (!syncState.pending || !syncState.online) return;
  const delay = RETRY_DELAYS[Math.min(retryStep, RETRY_DELAYS.length - 1)];
  retryStep += 1;
  retryTimer = setTimeout(() => flushReviews({ reason: 'retry' }), delay);
}

async function applyResultsToKeptDecks(results) {
  const bySet = new Map();
  for (const r of results) {
    if (r.setId == null || !isKept(r.setId)) continue;
    if (!bySet.has(String(r.setId))) bySet.set(String(r.setId), []);
    bySet.get(String(r.setId)).push(r);
  }
  for (const [setId, list] of bySet) {
    const last = new Map(list.map((r) => [String(r.cardId), r])); // later results win
    // eslint-disable-next-line no-await-in-loop
    await updateKeptCards(setId, [...last.keys()], (card) => {
      const r = last.get(String(card.id));
      if (r.status === 'skipped') return null; // the card was deleted on the server
      if (r.state && (r.status === 'applied' || r.status === 'duplicate')) {
        // Same rule as normalizeCard: a card with 0 repetitions (new, or just failed) has no anki state.
        return { ...card, anki: r.state.repetitions === 0 ? null : normalizeAnkiResponse(r.state) };
      }
      return card;
    }).catch((err) => console.warn('Offline copy not updated:', err));
  }
}

/**
 * Re-download kept decks (all, or `setIds`) that have no pending reviews. A deck deleted on the
 * server loses its offline copy. Stops at the first network error.
 */
export async function refreshKeptDecks(setIds = null) {
  if (currentUserId() == null) return;
  const pendingSets = new Set(reviewQueue.pending().map((e) => String(e.setId)));
  const ids = (setIds || Object.keys(keptIndex())).map(String).filter((id) => isKept(id) && !pendingSets.has(id));
  for (const id of ids) {
    try {
      // eslint-disable-next-line no-await-in-loop
      const raw = await flashcardApi.getSet(id);
      // eslint-disable-next-line no-await-in-loop
      if (raw && raw.set_id) await saveDeck(deckFromBackend(raw));
    } catch (err) {
      const status = err?.response?.status;
      if (status === 404) {
        // eslint-disable-next-line no-await-in-loop
        await removeDeck(id).catch(() => {});
        continue;
      }
      if (!err?.response) return; // offline again
      console.warn('Offline copy refresh failed:', err);
    }
  }
}

/** Send pending reviews now. Resolves with the queue's summary (or null when signed out). */
export async function flushReviews({ reason = 'manual' } = {}) {
  if (currentUserId() == null) { recount(); return null; }
  if (!reviewQueue.pending().length && reason !== 'online') { recount(); return null; }
  if (!syncState.online) { recount(); return null; } // the 'online' event sends them
  syncState.syncing = true;
  let summary = null;
  try {
    summary = await reviewQueue.flush();
  } catch (err) {
    console.warn('Review sync failed:', err);
  } finally {
    syncState.syncing = reviewQueue.isFlushing();
    recount();
  }
  if (!summary) return null;

  syncState.lastError = ['ok', 'idle'].includes(summary.status) ? null : summary.status;
  if (summary.results.length) {
    syncState.lastSyncedAt = new Date().toISOString();
    syncState.lastDropped = summary.dropped;
    await applyResultsToKeptDecks(summary.results);
  }
  if (syncState.lastError) {
    scheduleRetry();
  } else {
    retryStep = 0;
    clearTimeout(retryTimer);
    if (summary.results.length && !syncState.pending) {
      syncState.justSynced = true;
      clearTimeout(syncedTimer);
      syncedTimer = setTimeout(() => { syncState.justSynced = false; }, SYNCED_FLASH_MS);
    }
    // A review sent straight away already updated the copy from its result (above); re-download
    // only when the connection came back or reviews had been waiting.
    if ((summary.results.length && reason !== 'review') || reason === 'online') {
      const setIds = reason === 'online' ? null : [...new Set(summary.results.map((r) => String(r.setId)))];
      await refreshKeptDecks(setIds);
    }
  }
  return summary;
}

// ── start-up ─────────────────────────────────────────────────────────────────

let started = false;

/** Install listeners and send anything left from earlier visits. Safe to call more than once. */
export function startReviewSync() {
  if (started) { flushReviews({ reason: 'start' }); return; }
  started = true;
  recount();

  window.addEventListener('online', () => {
    syncState.online = true;
    retryStep = 0;
    flushReviews({ reason: 'online' });
  });
  window.addEventListener('offline', () => {
    syncState.online = false;
    clearTimeout(retryTimer);
  });
  // Another tab queued or sent reviews.
  window.addEventListener('storage', (e) => { if (e.key === QUEUE_KEY || e.key === null) recount(); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && syncState.pending) flushReviews({ reason: 'visible' });
  });
  store.watch((state) => state.user, () => { recount(); flushReviews({ reason: 'start' }); });

  flushReviews({ reason: 'start' });
}
