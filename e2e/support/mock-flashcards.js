// In-memory fake of the flashcard endpoints (/api/flashcards/**) for UI tests (T-017).
// Used by MockApi (./mock-api.js): `mockApi.flashcards.addSet(...)` seeds decks; requests are
// answered with the backend's shapes (snake_case rows, { success, data } envelopes), including
// study_settings on decks and set_study_settings on mixed-deck card rows.
const crypto = require('crypto');

const today = () => new Date().toISOString().slice(0, 10);
const clone = (v) => JSON.parse(JSON.stringify(v));

class FlashcardFake {
  constructor() {
    this.sets = [];   // backend set rows (with study_settings)
    this.cards = [];  // backend card rows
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

  addCard(setId, { term, definition, due = false }) {
    const card = {
      card_id: crypto.randomUUID(), set_id: setId, user_id: 1, term, definition, content_hash: 'x'.repeat(64),
      ease_factor: '2.50', interval_days: due ? 1 : 0, repetitions: due ? 1 : 0, due_date: today(), last_reviewed: null,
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

    if (method === 'GET' && path === '/flashcards/folders/tree') return ok([]);
    if (method === 'GET' && path === '/flashcards/folders') return ok([]);
    if (method === 'GET' && (m = path.match(/^\/flashcards\/folders\/([^/]+)$/))) {
      const scope = m[1] === 'root' ? null : m[1];
      return ok({ folder: null, subfolders: [], sets: this.sets.filter((s) => s.folder_id === scope).map((s) => this.listRow(s)) });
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
    if (method === 'GET' && path.startsWith('/flashcards/study')) {
      const rows = this.cards.map((c) => ({ ...this.cardRow(c), card_type: c.repetitions > 0 ? 'review' : 'new' }));
      return ok({ due: rows.filter((r) => r.card_type === 'review'), new: rows.filter((r) => r.card_type === 'new') });
    }
    return undefined;
  }
}

module.exports = { FlashcardFake };
