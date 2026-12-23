// T-019: unit tests (Node only, no browser) for src/studyOffline/reviewQueue.js, the persistent
// queue of flashcard reviews: storage, ordering, batching, which results remove an entry, error
// handling, the legacy fallback, users, and one flush at a time.
const { test, expect } = require('@playwright/test');
const { createReviewQueue, applyPendingToCards, classifyError, makeUuid, QUEUE_KEY } = require('../src/studyOffline/reviewQueue.js');

// Node-only: run once, in the desktop project (isMobile is a config option, no browser is started).
test.skip(({ isMobile }) => isMobile, 'Node-only unit tests run once');

class MemoryStorage {
  constructor() { this.map = new Map(); }
  getItem(k) { return this.map.has(k) ? this.map.get(k) : null; }
  setItem(k, v) { this.map.set(k, String(v)); }
  removeItem(k) { this.map.delete(k); }
}

const httpError = (status, data = {}) => Object.assign(new Error(`HTTP ${status}`), { response: { status, data } });
const networkError = () => new Error('Network Error');

function setup({ send, sendLegacy = null, user = 1, chunkSize, start = Date.parse('2026-12-20T10:00:00Z') } = {}) {
  const storage = new MemoryStorage();
  let t = start;
  let n = 0;
  const ctx = { user };
  const queue = createReviewQueue({
    storage,
    send: send || (async (entries) => entries.map((e) => ({ id: e.id, status: 'applied', state: { repetitions: 1 } }))),
    sendLegacy,
    getUserId: () => ctx.user,
    now: () => new Date((t += 1000)),
    uuid: () => `id-${++n}`,
    chunkSize,
  });
  return { queue, storage, ctx };
}

test('enqueue stores the review with its time, grade and user, oldest first', async () => {
  const { queue, storage } = setup();
  queue.enqueue({ cardId: 'c1', setId: 's1', rating: 2, contentHash: 'h1' });
  queue.enqueue({ cardId: 'c2', setId: 's1', rating: 0 });
  const stored = JSON.parse(storage.getItem(QUEUE_KEY));
  expect(stored).toEqual([
    { id: 'id-1', userId: 1, cardId: 'c1', setId: 's1', rating: 2, grade: 4, reviewedAt: '2026-12-20T10:00:01.000Z', contentHash: 'h1' },
    { id: 'id-2', userId: 1, cardId: 'c2', setId: 's1', rating: 0, grade: 1, reviewedAt: '2026-12-20T10:00:02.000Z', contentHash: null },
  ]);
  // A new queue object (a reload) sees the same entries.
  const again = createReviewQueue({ storage, send: async () => [], getUserId: () => 1 });
  expect(again.pending().map((e) => e.id)).toEqual(['id-1', 'id-2']);
});

test('flush sends in order, in chunks, and empties the queue when everything is accepted', async () => {
  const batches = [];
  const { queue, storage } = setup({
    chunkSize: 2,
    send: async (entries) => { batches.push(entries.map((e) => e.id)); return entries.map((e) => ({ id: e.id, status: 'applied' })); },
  });
  for (let i = 0; i < 5; i++) queue.enqueue({ cardId: `c${i}`, setId: 's', rating: 2 });
  const summary = await queue.flush();
  expect(batches).toEqual([['id-1', 'id-2'], ['id-3', 'id-4'], ['id-5']]);
  expect(summary).toMatchObject({ status: 'ok', sent: 5, dropped: 0, remaining: 0 });
  expect(storage.getItem(QUEUE_KEY)).toBeNull();
});

test('applied, duplicate, skipped and rejected leave the queue; a missing result stays', async () => {
  const { queue } = setup({
    send: async (entries) => [
      { id: entries[0].id, status: 'applied' },
      { id: entries[1].id, status: 'duplicate' },
      { id: entries[2].id, status: 'skipped', reason: 'card_not_found' },
      { id: entries[3].id, status: 'rejected', reason: 'reviewed_at_too_old' },
      // entries[4]: no result
    ],
  });
  for (let i = 0; i < 5; i++) queue.enqueue({ cardId: `c${i}`, setId: 's', rating: 2 });
  const summary = await queue.flush();
  expect(summary).toMatchObject({ status: 'error', sent: 2, dropped: 2, remaining: 1 });
  expect(queue.pending().map((e) => e.id)).toEqual(['id-5']);
  expect(summary.results.map((r) => [r.cardId, r.setId, r.status])).toEqual([
    ['c0', 's', 'applied'], ['c1', 's', 'duplicate'], ['c2', 's', 'skipped'], ['c3', 's', 'rejected'],
  ]);
});

test('network and server errors keep the queue; later chunks are not sent', async () => {
  for (const [err, kind] of [[networkError(), 'offline'], [httpError(500), 'error'], [httpError(401), 'auth']]) {
    let calls = 0;
    const { queue } = setup({ chunkSize: 1, send: async (entries) => { calls += 1; if (calls === 2) throw err; return [{ id: entries[0].id, status: 'applied' }]; } });
    for (let i = 0; i < 3; i++) queue.enqueue({ cardId: `c${i}`, setId: 's', rating: 2 });
    const summary = await queue.flush();
    expect(summary.status).toBe(kind);
    expect(calls).toBe(2);
    expect(queue.pending().map((e) => e.id)).toEqual(['id-2', 'id-3']);
  }
});

test('the retry after a failure sends the same ids again', async () => {
  const seen = [];
  let fail = true;
  const { queue } = setup({ send: async (entries) => { seen.push(entries.map((e) => e.id)); if (fail) { fail = false; throw networkError(); } return entries.map((e) => ({ id: e.id, status: 'duplicate' })); } });
  queue.enqueue({ cardId: 'c1', setId: 's', rating: 3 });
  queue.enqueue({ cardId: 'c2', setId: 's', rating: 3 });
  await queue.flush();
  await queue.flush();
  expect(seen).toEqual([['id-1', 'id-2'], ['id-1', 'id-2']]);
  expect(queue.pending()).toEqual([]);
});

test('404 / 503 migration_required fall back to the legacy endpoint one by one', async () => {
  for (const err of [httpError(404), httpError(503, { code: 'migration_required' })]) {
    const legacy = [];
    const { queue } = setup({
      send: async () => { throw err; },
      sendLegacy: async (e) => {
        legacy.push([e.cardId, e.rating]);
        if (e.cardId === 'gone') throw httpError(404);
        return { repetitions: 1 };
      },
    });
    queue.enqueue({ cardId: 'c1', setId: 's', rating: 2 });
    queue.enqueue({ cardId: 'gone', setId: 's', rating: 1 });
    queue.enqueue({ cardId: 'c3', setId: 's', rating: 3 });
    const summary = await queue.flush();
    expect(legacy).toEqual([['c1', 2], ['gone', 1], ['c3', 3]]);
    expect(summary).toMatchObject({ status: 'ok', sent: 2, dropped: 1, remaining: 0 });
  }
  // A 503 without the migration code is a plain server error: keep everything.
  const { queue } = setup({ send: async () => { throw httpError(503); }, sendLegacy: async () => ({}) });
  queue.enqueue({ cardId: 'c1', setId: 's', rating: 2 });
  expect((await queue.flush()).status).toBe('error');
  expect(queue.pending()).toHaveLength(1);
});

test('a legacy network error stops and keeps the rest', async () => {
  let calls = 0;
  const { queue } = setup({
    send: async () => { throw httpError(404); },
    sendLegacy: async () => { calls += 1; if (calls === 2) throw networkError(); return {}; },
  });
  for (let i = 0; i < 3; i++) queue.enqueue({ cardId: `c${i}`, setId: 's', rating: 2 });
  const summary = await queue.flush();
  expect(summary.status).toBe('offline');
  expect(queue.pending().map((e) => e.cardId)).toEqual(['c1', 'c2']);
});

test('only the signed-in user\'s reviews are sent; signed out sends nothing', async () => {
  const sent = [];
  const { queue, ctx } = setup({ send: async (entries) => { sent.push(...entries.map((e) => e.cardId)); return entries.map((e) => ({ id: e.id, status: 'applied' })); } });
  queue.enqueue({ cardId: 'mine', setId: 's', rating: 2 });
  ctx.user = 2;
  queue.enqueue({ cardId: 'theirs', setId: 's', rating: 2 });
  ctx.user = null;
  expect((await queue.flush()).status).toBe('signed-out');
  expect(queue.pending()).toEqual([]);
  ctx.user = 1;
  await queue.flush();
  expect(sent).toEqual(['mine']);
  ctx.user = 2;
  expect(queue.pending().map((e) => e.cardId)).toEqual(['theirs']);
});

test('one flush at a time; reviews added during a flush go in a follow-up run', async () => {
  let release;
  const calls = [];
  const { queue } = setup({
    send: async (entries) => {
      calls.push(entries.map((e) => e.cardId));
      if (calls.length === 1) await new Promise((r) => { release = r; });
      return entries.map((e) => ({ id: e.id, status: 'applied' }));
    },
  });
  queue.enqueue({ cardId: 'a', setId: 's', rating: 2 });
  const first = queue.flush();
  await new Promise((r) => setTimeout(r, 0));
  queue.enqueue({ cardId: 'b', setId: 's', rating: 2 });
  const second = queue.flush();
  expect(queue.isFlushing()).toBe(true);
  release();
  const [s1, s2] = await Promise.all([first, second]);
  expect(s1).toBe(s2);
  expect(calls).toEqual([['a'], ['b']]);
  expect(s1).toMatchObject({ status: 'ok', sent: 2, remaining: 0 });
});

test('removing sent entries keeps entries another tab added meanwhile', async () => {
  const { queue, storage } = setup({
    send: async (entries) => {
      // Another tab appends while this request is in flight.
      const list = JSON.parse(storage.getItem(QUEUE_KEY));
      list.push({ id: 'other-tab', userId: 1, cardId: 'x', setId: 's', rating: 2, grade: 4, reviewedAt: '2026-12-20T10:05:00.000Z' });
      storage.setItem(QUEUE_KEY, JSON.stringify(list));
      return entries.map((e) => ({ id: e.id, status: 'applied' }));
    },
  });
  queue.enqueue({ cardId: 'a', setId: 's', rating: 2 });
  await queue.flush();
  // The follow-up loop sends the other tab's entry too (it was pending for the same user).
  expect(queue.pending()).toEqual([]);
  expect(storage.getItem(QUEUE_KEY)).toBeNull();
});

test('corrupt storage reads as an empty queue; a full storage still keeps the review in memory', async () => {
  const { queue, storage } = setup();
  storage.setItem(QUEUE_KEY, '{not json');
  expect(queue.pending()).toEqual([]);
  storage.setItem = () => { throw new Error('QuotaExceededError'); };
  const events = [];
  queue.subscribe((e) => events.push(e));
  queue.enqueue({ cardId: 'a', setId: 's', rating: 2 });
  expect(events[0]).toMatchObject({ type: 'enqueued', saved: false });
  expect(queue.pending().map((e) => e.cardId)).toEqual(['a']);
  const summary = await queue.flush();
  expect(summary).toMatchObject({ status: 'ok', sent: 1, remaining: 0 });
});

test('classifyError, makeUuid and applyPendingToCards', () => {
  expect(classifyError(networkError())).toBe('offline');
  expect(classifyError(httpError(403))).toBe('auth');
  expect(classifyError(httpError(404))).toBe('unsupported');
  expect(classifyError(httpError(503, { code: 'migration_required' }))).toBe('unsupported');
  expect(classifyError(httpError(400))).toBe('error');
  expect(makeUuid()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);

  const review = (anki, rating) => ({ repetitions: (anki ? anki.repetitions : 0) + 1, last: rating });
  const cards = [{ id: 'a', anki: null }, { id: 'b', anki: { repetitions: 3 } }, { id: 'c', anki: null }];
  const entries = [{ cardId: 'a', rating: 2 }, { cardId: 'b', rating: 3 }, { cardId: 'a', rating: 1 }];
  expect(applyPendingToCards(cards, entries, review)).toEqual([
    { id: 'a', anki: { repetitions: 2, last: 1 } },
    { id: 'b', anki: { repetitions: 4, last: 3 } },
    cards[2],
  ]);
});
