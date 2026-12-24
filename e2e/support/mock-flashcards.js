// In-memory fake of the flashcard endpoints (/api/flashcards/**) for UI tests (T-017).
// Used by MockApi (./mock-api.js): `mockApi.flashcards.addSet(...)` seeds decks; requests are
// answered with the backend's shapes (snake_case rows, { success, data } envelopes), including
// study_settings on decks and set_study_settings on mixed-deck card rows.
// T-022: folders (`addFolder`, tree / one-level view / CRUD / move), folder-scoped study, and
// cards that are due later (`later: true`).
const crypto = require('crypto');

// Local date, as the app judges "due today" (src/date.js getTodayDate). With the UTC date the
// fake's due cards weren't due yet in the browser on evenings west of UTC (T-022).
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const clone = (v) => JSON.parse(JSON.stringify(v));

class FlashcardFake {
  constructor() {
    this.sets = [];   // backend set rows (with study_settings)
    this.cards = [];  // backend card rows
    this.folders = []; // backend folder rows (T-022)
  }

  /** Seed a folder (T-022). Returns the folder row. */
  addFolder({ title, color = '#4CAF50', parentFolderId = null }) {
    const folder = {
      folder_id: crypto.randomUUID(), user_id: 1, title, color, parent_folder_id: parentFolderId,
      created_at: new Date().toISOString(),
    };
    this.folders.push(folder);
    return folder;
  }

  folder(id) { return this.folders.find((f) => f.folder_id === id); }

  /** id and every folder below it. */
  subtree(id) {
    const out = [id];
    this.folders.filter((f) => f.parent_folder_id === id).forEach((f) => out.push(...this.subtree(f.folder_id)));
    return out;
  }

  /** GET /flashcards/folders/tree as the backend sends it: { folders: [{ ..., subfolders, sets }], unorganised_sets }. */
  tree() {
    const node = (f) => ({
      ...clone(f),
      subfolders: this.folders.filter((c) => c.parent_folder_id === f.folder_id).map(node),
      sets: this.sets.filter((s) => s.folder_id === f.folder_id).map((s) => this.listRow(s)),
    });
    return {
      folders: this.folders.filter((f) => !f.parent_folder_id).map(node),
      unorganised_sets: this.sets.filter((s) => !s.folder_id).map((s) => this.listRow(s)),
    };
  }

  studyRows(cards) {
    const rows = cards.map((c) => this.cardRow(c));
    const isDue = (r) => r.repetitions > 0 && r.due_date <= today();
    return {
      due: rows.filter(isDue).map((r) => ({ ...r, card_type: 'review' })),
      new: rows.filter((r) => r.repetitions === 0).map((r) => ({ ...r, card_type: 'new' })),
    };
  }

  /**
   * Seed a deck. cards: [{ term, definition, due?: true }] (due = reviewed before and due today).
   * Returns the set row.
   */
  addSet({ title, studySettings = {}, folderId = null, cards = [] }) {
    const set = {
      set_id: crypto.randomUUID(), user_id: 1, title, description: JSON.stringify({ options: { newPerDay: 20, orderMode: 'random' } }),
      tags: [], folder_id: folderId, study_settings: clone(studySettings), created_at: new Date().toISOString(),
    };
    this.sets.push(set);
    cards.forEach((c) => this.addCard(set.set_id, c));
    return set;
  }

  addCard(setId, { term, definition, due = false, later = false }) {
    // due = reviewed before and due today; later (T-022) = reviewed, due in 3 days
    const reviewed = due || later;
    const card = {
      card_id: crypto.randomUUID(), set_id: setId, user_id: 1, term, definition, content_hash: 'x'.repeat(64),
      ease_factor: '2.50', interval_days: reviewed ? 1 : 0, repetitions: reviewed ? 1 : 0,
      due_date: later ? '2999-01-01' : today(), last_reviewed: null,
    };
    this.cards.push(card);
    return card;
  }

  set(id) { return this.sets.find((s) => s.set_id === id); }

  listRow(s) {
    const own = this.cards.filter((c) => c.set_id === s.set_id);
    return {
      ...clone(s),
      card_count: own.length,
      due_count: own.filter((c) => c.repetitions > 0 && c.due_date <= today()).length,
    };
  }

  cardRow(c) {
    const s = this.set(c.set_id);
    return { ...clone(c), set_title: s.title, folder_id: s.folder_id, set_study_settings: clone(s.study_settings) };
  }

  applySettings(s, value) {
    if (!value) return;
    const merged = { ...s.study_settings, ...value };
    s.study_settings = Object.fromEntries(Object.entries(merged).filter(([, v]) => v !== null));
  }

  /** Answer a request, or return undefined to fall through. */
  handle(method, path, body) {
    const ok = (data, status = 200) => ({ status, body: { success: true, data } });
    let m;

    if (method === 'GET' && path === '/flashcards/folders/tree') return ok(this.tree());
    if (method === 'GET' && path === '/flashcards/folders') return ok(this.folders.map(clone));
    if (method === 'POST' && path === '/flashcards/folders') {
      return ok(clone(this.addFolder({ title: body.title, color: body.color, parentFolderId: body.parent_folder_id ?? null })), 201);
    }
    if ((m = path.match(/^\/flashcards\/folders\/([^/]+)\/move$/)) && method === 'PATCH') {
      const f = this.folder(m[1]);
      if (!f) return { status: 404, body: { message: 'Folder not found' } };
      f.parent_folder_id = body.parent_folder_id ?? null;
      return ok(clone(f));
    }
    if ((m = path.match(/^\/flashcards\/folders\/([^/]+)$/))) {
      const scope = m[1] === 'root' ? null : m[1];
      const f = scope && this.folder(scope);
      if (scope && !f) return { status: 404, body: { message: 'Folder not found' } };
      if (method === 'GET') {
        return ok({
          folder: f ? clone(f) : null,
          subfolders: this.folders.filter((x) => (x.parent_folder_id ?? null) === scope).map(clone),
          sets: this.sets.filter((s) => s.folder_id === scope).map((s) => this.listRow(s)),
        });
      }
      if (method === 'PUT') {
        if (body.title) f.title = body.title;
        if (body.color) f.color = body.color;
        if ('parent_folder_id' in body) f.parent_folder_id = body.parent_folder_id ?? null;
        return ok(clone(f));
      }
      if (method === 'DELETE') {
        this.folders = this.folders.filter((x) => x !== f);
        this.folders.forEach((x) => { if (x.parent_folder_id === f.folder_id) x.parent_folder_id = null; });
        this.sets.forEach((x) => { if (x.folder_id === f.folder_id) x.folder_id = null; });
        return { status: 200, body: { success: true } };
      }
    }
    if (method === 'PATCH' && (m = path.match(/^\/flashcards\/sets\/([^/]+)\/move$/))) {
      const st = this.set(m[1]);
      if (!st) return { status: 404, body: { message: 'Set not found' } };
      st.folder_id = body.folder_id ?? null;
      return ok(clone(st));
    }
    if (method === 'GET' && path === '/flashcards/sets') return ok(this.sets.map((s) => this.listRow(s)));
    if (method === 'POST' && path === '/flashcards/sets') {
      const s = this.addSet({ title: body.title, folderId: body.folder_id ?? null });
      s.description = body.description ?? null;
      this.applySettings(s, body.study_settings);
      return ok(clone(s), 201);
    }
    if ((m = path.match(/^\/flashcards\/sets\/([^/]+)$/))) {
      const s = this.set(m[1]);
      if (!s) return { status: 404, body: { message: 'Set not found' } };
      if (method === 'GET') {
        return ok({ ...clone(s), cards: this.cards.filter((c) => c.set_id === s.set_id).map(clone) });
      }
      if (method === 'PUT') {
        Object.assign(s, { title: body.title, description: body.description ?? null, folder_id: body.folder_id ?? null });
        this.applySettings(s, body.study_settings);
        return ok(clone(s));
      }
      if (method === 'DELETE') {
        this.sets = this.sets.filter((x) => x !== s);
        this.cards = this.cards.filter((c) => c.set_id !== s.set_id);
        return { status: 200, body: { success: true } };
      }
    }
    if (method === 'POST' && (m = path.match(/^\/flashcards\/sets\/([^/]+)\/cards$/))) {
      const list = Array.isArray(body) ? body : [body];
      return ok(list.map((c) => clone(this.addCard(m[1], c))), 201);
    }
    if ((m = path.match(/^\/flashcards\/cards\/([^/]+)$/)) && m[1] !== 'all') {
      const c = this.cards.find((x) => x.card_id === m[1]);
      if (!c) return { status: 404, body: { message: 'Card not found' } };
      if (method === 'PUT') { Object.assign(c, { term: body.term, definition: body.definition }); return ok(clone(c)); }
      if (method === 'DELETE') { this.cards = this.cards.filter((x) => x !== c); return { status: 200, body: { success: true } }; }
    }
    if (method === 'POST' && (m = path.match(/^\/flashcards\/cards\/([^/]+)\/review$/))) {
      const c = this.cards.find((x) => x.card_id === m[1]);
      if (!c) return { status: 404, body: { message: 'Card not found' } };
      c.repetitions += 1;
      c.interval_days = 1;
      return ok({ ease_factor: 2.5, interval_days: 1, repetitions: c.repetitions, due_date: today() });
    }
    if (method === 'GET' && path === '/flashcards/cards/all') return ok(this.cards.map((c) => this.cardRow(c)));
    if (method === 'GET' && (m = path.match(/^\/flashcards\/study\/folder\/([^/]+)$/))) {
      if (!this.folder(m[1])) return { status: 404, body: { message: 'Folder not found' } };
      const ids = this.subtree(m[1]);
      return ok(this.studyRows(this.cards.filter((c) => ids.includes(this.set(c.set_id).folder_id))));
    }
    if (method === 'GET' && path === '/flashcards/study') return ok(this.studyRows(this.cards));
    return undefined;
  }
}

module.exports = { FlashcardFake };
