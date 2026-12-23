/**
 * Decks kept on the device for offline study (T-019).
 *
 * "Keep offline" on a deck stores its cards with their SM-2 state in IndexedDB
 * (database `portfolio-study-offline`, store `decks`, keyed by set id). A small index of which
 * decks are kept lives in localStorage (`study-offline-decks`: { [setId]: { title, cardCount,
 * savedAt } }) so the deck tiles can show it without waiting for IndexedDB.
 *
 * Card shape is the frontend one ({ id, front, back, setId, anki, contentHash }).
 * Audio clips (T-018) are not stored yet.
 */

export const INDEX_KEY = 'study-offline-decks';
const DB_NAME = 'portfolio-study-offline';
const STORE = 'decks';

let dbPromise = null;

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not available'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'setId' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('IndexedDB open blocked'));
  }).catch((err) => {
    dbPromise = null; // allow a later retry
    throw err;
  });
  return dbPromise;
}

function tx(mode, fn) {
  return openDb().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const store = t.objectStore(STORE);
    let result;
    Promise.resolve(fn(store, (v) => { result = v; })).catch(reject);
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('IndexedDB transaction aborted'));
  }));
}

const plain = (v) => JSON.parse(JSON.stringify(v));

// ── index (localStorage) ─────────────────────────────────────────────────────

export function keptIndex() {
  try {
    const raw = JSON.parse(localStorage.getItem(INDEX_KEY) || '{}');
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  } catch {
    return {};
  }
}

function writeIndex(index) {
  try { localStorage.setItem(INDEX_KEY, JSON.stringify(index)); } catch (err) { console.warn('Offline deck index not saved:', err); }
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('study-offline-decks-changed'));
}

export function isKept(setId) {
  return Object.prototype.hasOwnProperty.call(keptIndex(), String(setId));
}

// ── decks (IndexedDB) ────────────────────────────────────────────────────────

/** Store (or replace) a deck: { id, title, options, folderId, cards }. */
export async function saveDeck(set) {
  const record = {
    setId: String(set.id),
    title: set.title,
    options: set.options || null,
    folderId: set.folderId ?? null,
    cards: plain(set.cards || []),
    savedAt: new Date().toISOString(),
  };
  await tx('readwrite', (store) => { store.put(record); });
  writeIndex({ ...keptIndex(), [record.setId]: { title: record.title, cardCount: record.cards.length, savedAt: record.savedAt } });
  return record;
}

/** The kept deck in the frontend set shape, or null. */
export async function getDeck(setId) {
  const record = await tx('readonly', (store, done) => {
    const req = store.get(String(setId));
    req.onsuccess = () => done(req.result || null);
  });
  if (!record) return null;
  return {
    id: record.setId,
    title: record.title,
    options: record.options || { newPerDay: 20, orderMode: 'random' },
    folderId: record.folderId ?? null,
    cards: record.cards || [],
    savedAt: record.savedAt,
    offline: true,
  };
}

export async function removeDeck(setId) {
  const index = keptIndex();
  delete index[String(setId)];
  writeIndex(index);
  await tx('readwrite', (store) => { store.delete(String(setId)); });
}

/**
 * Change cards of a kept deck in place: `update(card) => card | null` (null removes it).
 * `cardIds` limits which cards are passed. Does nothing when the deck isn't kept.
 */
export async function updateKeptCards(setId, cardIds, update) {
  if (!isKept(setId)) return false;
  const ids = cardIds ? new Set(cardIds.map(String)) : null;
  return tx('readwrite', (store, done) => {
    const req = store.get(String(setId));
    req.onsuccess = () => {
      const record = req.result;
      if (!record) { done(false); return; }
      record.cards = (record.cards || [])
        .map((c) => (!ids || ids.has(String(c.id)) ? update(c) : c))
        .filter(Boolean);
      store.put(record);
      done(true);
    };
  });
}
