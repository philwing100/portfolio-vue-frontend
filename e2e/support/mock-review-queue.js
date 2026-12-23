// Fake flashcard decks + review endpoints for the offline study tests (T-019).
//
//   const backend = installDeckBackend(mockApi, { sets: [makeSet('Networks', ['Latency', 'Delay'], ...)] });
//   backend.reviews        -> reviews the fake applied, in order ({ id, card_id, grade, reviewed_at })
//   backend.batchCalls     -> bodies of POST /flashcards/reviews
//   backend.mode           -> 'batch' (default) | 'no-batch' (404, an old backend) | 'migration-missing' (503)
//   backend.loseResponses  -> n: apply the next n batches but drop the response (the client sees a network error)
//   backend.deleteCard(id) -> later reviews of it are 'skipped'
//
// Network helpers: blockApi(page) makes every backend request fail (server unreachable, the
// browser still thinks it's online) and returns an unblock function; goOffline/goOnline toggle
// the browser's offline mode (window 'offline' / 'online' events) and block the API meanwhile.
const { API_ORIGIN } = require('./mock-api');

let seq = 0;
const pad = (n, w = 12) => String(n).padStart(w, '0');
const uuidFor = (prefix, n) => `${prefix}-1111-4111-8111-${pad(n)}`;

/** A backend set row with cards. cards: [[term, definition], ...] */
function makeSet(title, cards) {
  seq += 1;
  const setId = uuidFor(`5e7${pad(seq, 5)}`, seq);
  return {
    set_id: setId,
    user_id: 1,
    title,
    description: null,
    tags: [],
    folder_id: null,
    cards: cards.map(([term, definition], i) => ({
      card_id: uuidFor(`ca${pad(seq, 3)}${pad(i, 3)}`, seq * 100 + i),
      set_id: setId,
      user_id: 1,
      term,
      definition,
      content_hash: (`${seq}${i}`.repeat(64)).slice(0, 64).replace(/[^0-9a-f]/g, 'a'),
      ease_factor: '2.50',
      interval_days: 0,
      repetitions: 0,
      due_date: new Date().toISOString().slice(0, 10),
      last_reviewed: null,
    })),
  };
}

// Backend SM-2 (routes/flashcards.js computeSM2), due date from the review time.
function sm2(card, grade, reviewedAt) {
  let ef = parseFloat(card.ease_factor);
  let interval;
  let reps;
  if (grade < 3) { reps = 0; interval = 1; } else {
    ef = Math.max(1.3, ef + 0.1 - (5 - grade) * (0.08 + (5 - grade) * 0.02));
    reps = card.repetitions + 1;
    interval = reps === 1 ? 1 : reps === 2 ? 6 : Math.round(card.interval_days * ef);
  }
  const due = new Date(reviewedAt);
  due.setDate(due.getDate() + interval);
  return { ease_factor: parseFloat(ef.toFixed(2)), interval_days: interval, repetitions: reps, due_date: due.toISOString().slice(0, 10) };
}

function installDeckBackend(mockApi, { sets = [] } = {}) {
  const backend = {
    sets,
    reviews: [],
    batchCalls: [],
    legacyCalls: [],
    mode: 'batch',
    loseResponses: 0,
    deleted: new Set(),
    applied: new Set(),
    card(id) {
      for (const s of this.sets) {
        const c = s.cards.find((x) => x.card_id === id);
        if (c) return c;
      }
      return null;
    },
    deleteCard(id) {
      this.deleted.add(id);
      for (const s of this.sets) s.cards = s.cards.filter((c) => c.card_id !== id);
    },
  };

  const json = (route, status, body) => route.fulfill({
    status, contentType: 'application/json', headers: mockApi.cors(), body: JSON.stringify(body),
  });
  const ok = (route, data, status = 200) => json(route, status, { success: true, data });
  const summary = (s) => {
    const { cards, ...rest } = s;
    return { ...rest, card_count: cards.length, due_count: 0 };
  };

  mockApi.on('GET', '/flashcards/folders/tree', (route) => ok(route, []));
  mockApi.on('GET', '/flashcards/folders/root', (route) => ok(route, { folder: null, subfolders: [], sets: backend.sets.map(summary) }));
  for (const s of sets) {
    mockApi.on('GET', `/flashcards/sets/${s.set_id}`, (route) => ok(route, JSON.parse(JSON.stringify(s))));
    for (const c of s.cards) {
      mockApi.on('POST', `/flashcards/cards/${c.card_id}/review`, (route, body) => {
        backend.legacyCalls.push({ card_id: c.card_id, body });
        const card = backend.card(c.card_id);
        if (!card) return json(route, 404, { message: 'Card not found' });
        const state = sm2(card, body.grade, new Date());
        Object.assign(card, state, { last_reviewed: new Date().toISOString() });
        backend.reviews.push({ id: null, card_id: c.card_id, grade: body.grade, reviewed_at: null, legacy: true });
        return ok(route, state);
      });
    }
  }

  mockApi.on('POST', '/flashcards/reviews', async (route, body) => {
    backend.batchCalls.push(body);
    if (backend.mode === 'no-batch') return json(route, 404, { message: 'Not found' });
    if (backend.mode === 'migration-missing') return json(route, 503, { success: false, code: 'migration_required' });
    const results = (body.reviews || []).map((r) => {
      if (backend.applied.has(r.id)) {
        const card = backend.card(r.card_id);
        return { id: r.id, card_id: r.card_id, status: 'duplicate', state: card && sm2State(card) };
      }
      const card = backend.card(r.card_id);
      if (!card) return { id: r.id, card_id: r.card_id, status: 'skipped', reason: 'card_not_found' };
      const state = sm2(card, r.grade, r.reviewed_at ? new Date(r.reviewed_at) : new Date());
      Object.assign(card, state, { last_reviewed: r.reviewed_at });
      backend.applied.add(r.id);
      backend.reviews.push({ id: r.id, card_id: r.card_id, grade: r.grade, reviewed_at: r.reviewed_at });
      return { id: r.id, card_id: r.card_id, status: 'applied', state };
    });
    if (backend.loseResponses > 0) {
      backend.loseResponses -= 1;
      return route.abort('failed');
    }
    return ok(route, { results });
  });

  return backend;
}

const sm2State = (c) => ({ ease_factor: parseFloat(c.ease_factor), interval_days: c.interval_days, repetitions: c.repetitions, due_date: c.due_date });

/** Make every backend request fail as if the server were unreachable. Returns unblock(). */
async function blockApi(page) {
  const handler = (route) => route.abort('internetdisconnected');
  await page.route(`${API_ORIGIN}/api/**`, handler);
  return () => page.unroute(`${API_ORIGIN}/api/**`, handler);
}

// Playwright's offline mode doesn't stop requests that page.route() answers (the fake backend),
// so going offline also blocks the API; going online unblocks it before the 'online' event fires.
const offlineUnblock = new WeakMap();
async function goOffline(page) {
  offlineUnblock.set(page, await blockApi(page));
  await page.context().setOffline(true);
}
async function goOnline(page) {
  const unblock = offlineUnblock.get(page);
  if (unblock) { await unblock(); offlineUnblock.delete(page); }
  await page.context().setOffline(false);
}

/** The persisted queue (localStorage 'study-review-queue'). */
async function storedQueue(page) {
  return page.evaluate(() => JSON.parse(localStorage.getItem('study-review-queue') || '[]'));
}

module.exports = { makeSet, installDeckBackend, blockApi, goOffline, goOnline, storedQueue };
