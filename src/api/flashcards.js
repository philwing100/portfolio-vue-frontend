/**
 * Flashcard REST API client.
 *
 * Endpoints (all under /api/flashcards/*):
 *   GET    /sets                    — list all sets; accepts ?folder_id= to scope
 *   POST   /sets                    — create set; accepts folder_id in body
 *   GET    /sets/:id                — get set + all cards with SM-2 state
 *   PUT    /sets/:id                — update set; accepts folder_id (null removes folder)
 *   DELETE /sets/:id                — delete set (cascades to cards)
 *   POST   /sets/:id/cards          — add one or many cards
 *   PUT    /cards/:id               — update card term/definition
 *   DELETE /cards/:id               — delete card
 *   POST   /cards/:id/review        — submit review grade, returns updated SM-2 state
 *   POST   /reviews                 — queued reviews in order (T-019): [{ id, card_id, grade, reviewed_at, content_hash? }]
 *   PATCH  /sets/:id/move           — move a set; body { folder_id: uuid|null }
 *   GET    /cards/all               — all due+new cards; optional ?page=&limit=
 *   GET    /study/folder/:folderId  — folder-scoped study session (recursive)
 *   GET    /folders                 — list folders; returns parent_folder_id per folder
 *   GET    /folders/:id             — one-level view; { folder, subfolders, sets }; id="root" for top-level
 *   POST   /folders                 — create folder; accepts parent_folder_id
 *   PUT    /folders/:id             — update folder; parent_folder_id key triggers reparent
 *   PATCH  /folders/:id/move        — move folder (rejects cycles); body { parent_folder_id: uuid|null }
 *   DELETE /folders/:id             — delete (ON DELETE SET NULL cleans up children)
 */

import { instance as axios } from '@/axios';

// Backend wraps all responses as { success, data, ... }. Unwrap to the payload.
const unwrap = r => (r.data && 'data' in r.data ? r.data.data : r.data);

// Map frontend 4-point rating → backend 6-point SM-2 grade
// 0=Again→1(fail), 1=Hard→3(pass/hard), 2=Good→4(pass/good), 3=Easy→5(pass/easy)
const GRADE_MAP = [1, 3, 4, 5];

// ── Normalization: backend shape → frontend shape ──────────────────────────

export function normalizeCard(c, setId) {
  return {
    id:    c.card_id,
    front: c.term,
    back:  c.definition,
    setId,
    // Mixed-deck endpoints (/cards/all, /study/folder) send each card's deck settings (T-017)
    promptSide: c.set_study_settings?.prompt_side ?? null,
    anki: c.repetitions === 0 ? null : {
      easeFactor:  c.ease_factor,
      interval:    c.interval_days,
      repetitions: c.repetitions,
      nextReview:  c.due_date,
    },
  };
}

/**
 * Normalize a backend set (with cards array) to the frontend set shape.
 * folder_id is now a first-class backend field; options are still in description JSON.
 */
export function normalizeSet(s) {
  let meta = {};
  try { meta = JSON.parse(s.description || '{}'); } catch { /* ignore bad JSON */ }
  return {
    id:       s.set_id,
    title:    s.title,
    // Prefer backend's folder_id; fall back to legacy description JSON for older records
    folderId:  s.folder_id ?? meta.folderId ?? null,
    options:   meta.options ?? { newPerDay: 20, orderMode: 'random' },
    // Per-deck study settings (T-017); promptSide null = follow the global "Start with side"
    studySettings: { promptSide: s.study_settings?.prompt_side ?? null },
    cards:     (s.cards || []).map(c => normalizeCard(c, s.set_id)),
    // Cached counts from folder-view endpoint (avoids fetching full cards just to render badges)
    cardCount: s.card_count ?? null,
    dueCount:  s.due_count  ?? null,
  };
}

/** Normalize a backend folder to the frontend folder shape. */
export function normalizeFolder(f) {
  return {
    id:             f.folder_id,
    title:          f.title,
    color:          f.color,
    parentFolderId: f.parent_folder_id ?? null,
  };
}

/**
 * Flatten a folder tree from GET /folders/tree into the flat frontend shape.
 * Accepts either a flat array (already has parent_folder_id on each node) or a
 * nested array where each node has a `children` field. In both cases the result
 * is a flat array of normalized folders — the parent relationship is preserved
 * in `parentFolderId`, so existing flat-filter code (visibleFolders, FolderTree)
 * keeps working without change.
 */
export function flattenFolderTree(tree) {
  const out = [];
  const walk = (nodes, parentId) => {
    (nodes || []).forEach(n => {
      const id = n.folder_id ?? n.id;
      out.push({
        id,
        title: n.title,
        color: n.color,
        parentFolderId: n.parent_folder_id ?? parentId ?? null,
      });
      if (Array.isArray(n.children) && n.children.length) walk(n.children, id);
    });
  };
  walk(Array.isArray(tree) ? tree : (tree?.folders ?? []), null);
  return out;
}

/** Normalize the SM-2 fields returned by POST /cards/:id/review */
export function normalizeAnkiResponse(d) {
  return {
    easeFactor:  d.ease_factor,
    interval:    d.interval_days,
    repetitions: d.repetitions,
    nextReview:  d.due_date,
  };
}

// ── Serialization: frontend shape → backend payload ────────────────────────

function serializeSetPayload(set) {
  return {
    title:     set.title,
    folder_id: set.folderId ?? null,
    // options remain in description; backend has no native field for them
    description: JSON.stringify({ options: set.options }),
    tags: [],
    // null clears the deck's choice (back to the global default)
    study_settings: { prompt_side: set.studySettings?.promptSide ?? null },
  };
}

// ── API methods ────────────────────────────────────────────────────────────

export const flashcardApi = {
  // Folders
  getFolders:   ()           => axios.get('/flashcards/folders').then(unwrap),
  // Authoritative folder structure — backend builds the tree, frontend just flattens.
  getFolderTree: ()          => axios.get('/flashcards/folders/tree').then(unwrap),
  createFolder: (folder)     => axios.post('/flashcards/folders', {
    title:            folder.title,
    color:            folder.color,
    parent_folder_id: folder.parentFolderId ?? null,
  }).then(unwrap),
  updateFolder: (id, folder) => axios.put(`/flashcards/folders/${id}`, {
    title:            folder.title,
    color:            folder.color,
    // Always include parent_folder_id (even as null) so the backend triggers a reparent
    parent_folder_id: folder.parentFolderId ?? null,
  }).then(unwrap),
  deleteFolder: (id)         => axios.delete(`/flashcards/folders/${id}`).then(unwrap),
  // One-level folder view: pass "root" for top-level. Returns { folder, subfolders, sets } with counts.
  getFolderView: (id)        => axios.get(`/flashcards/folders/${id ?? 'root'}`).then(unwrap),
  // Drag-and-drop moves. parentFolderId/folderId === null moves to root.
  moveFolder: (id, parentFolderId) => axios.patch(
    `/flashcards/folders/${id}/move`,
    { parent_folder_id: parentFolderId ?? null }
  ).then(unwrap),

  // Sets
  getSets:   (params)  => axios.get('/flashcards/sets', { params }).then(unwrap),
  getSet:    (id)      => axios.get(`/flashcards/sets/${id}`).then(unwrap),
  createSet: (set)     => axios.post('/flashcards/sets', serializeSetPayload(set)).then(unwrap),
  updateSet: (id, set) => axios.put(`/flashcards/sets/${id}`, serializeSetPayload(set)).then(unwrap),
  deleteSet: (id)      => axios.delete(`/flashcards/sets/${id}`).then(unwrap),
  moveSet:   (id, folderId) => axios.patch(
    `/flashcards/sets/${id}/move`,
    { folder_id: folderId ?? null }
  ).then(unwrap),

  // Cards — backend accepts a single object or an array
  addCards:   (setId, cards) => axios.post(
    `/flashcards/sets/${setId}/cards`,
    cards.map(c => ({ term: c.front, definition: c.back }))
  ).then(unwrap),
  updateCard: (id, card)     => axios.put(
    `/flashcards/cards/${id}`,
    { term: card.front, definition: card.back }
  ).then(unwrap),
  deleteCard: (id)           => axios.delete(`/flashcards/cards/${id}`).then(unwrap),

  // Review — posts grade, returns updated SM-2 state
  reviewCard: (cardId, rating) => axios.post(
    `/flashcards/cards/${cardId}/review`,
    { grade: GRADE_MAP[rating] }
  ).then(unwrap),

  // Offline review queue (T-019, src/studyOffline/): send queued entries in order, each with its
  // own id (idempotent) and review time. Resolves to the per-entry results.
  submitReviews: (entries) => axios.post('/flashcards/reviews', {
    reviews: entries.map(e => ({
      id:          e.id,
      card_id:     e.cardId,
      grade:       e.grade,
      reviewed_at: e.reviewedAt,
      ...(e.contentHash ? { content_hash: e.contentHash } : {}),
    })),
  }, { timeout: 20000 }).then(unwrap).then(d => d?.results ?? []),

  // All due+new cards across all sets (optional pagination)
  getAllCards: (params) => axios.get('/flashcards/cards/all', { params }).then(unwrap),

  // Folder-scoped study session — returns due+new cards recursively for a folder
  getFolderStudy: (folderId) => axios.get(`/flashcards/study/folder/${folderId}`).then(unwrap),
};
