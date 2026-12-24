// T-022 unit tests (pure functions, run in Node by Playwright; no browser page):
//   src/anki.js (SM-2 reviewCard, isDue/isNew, buildSession) on a fixed clock, and
//   src/api/flashcards.js (rating -> backend grade, backend <-> frontend shapes) with axios stubbed.
// Table-driven like ts-fsrs / supermemo: rating sequences and the expected schedule after each.
const { test, expect } = require('@playwright/test');
const { loadSrc, axiosStub } = require('./support/node-src');
const { atTime } = require('./support/fixed-clock');

// Pure functions: run once, not per browser project.
test.beforeEach(({}, testInfo) => { // eslint-disable-line no-empty-pattern
  test.skip(testInfo.project.name !== 'desktop', 'node-only unit tests run in one project');
});

const TODAY = '2026-12-06';
const NOON = `${TODAY}T12:00:00Z`; // the same local date from UTC-11 to UTC+11
const addDays = (ymd, n) => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const AGAIN = 0; const HARD = 1; const GOOD = 2; const EASY = 3;

/** Apply ratings from a new card; returns every state. */
function run(reviewCard, ratings, start = null) {
  let s = start;
  return ratings.map((r) => { s = reviewCard(s, r); return s; });
}

test.describe('reviewCard (SM-2)', () => {
  test('first review of a new card, every rating', async () => {
    const { reviewCard, initAnki } = await loadSrc('anki.js');
    expect(initAnki()).toEqual({ easeFactor: 2.5, interval: 0, repetitions: 0, nextReview: null });
    const cases = [
      // rating, interval, repetitions, ease
      [AGAIN, 1, 0, 2.5],
      [HARD, 1, 1, 2.36],
      [GOOD, 1, 1, 2.5],
      [EASY, 1, 1, 2.6],
    ];
    await atTime(NOON, () => {
      for (const [rating, interval, reps, ease] of cases) {
        for (const start of [null, initAnki()]) { // null = never reviewed
          const s = reviewCard(start, rating);
          expect(s, `rating ${rating}`).toMatchObject({ interval, repetitions: reps, nextReview: addDays(TODAY, interval) });
          expect(s.easeFactor).toBeCloseTo(ease, 10);
        }
      }
    });
  });

  test('golden sequences', async () => {
    const { reviewCard } = await loadSrc('anki.js');
    const sequences = [
      // name, ratings, expected intervals, expected repetitions
      ['Good x5', [GOOD, GOOD, GOOD, GOOD, GOOD], [1, 6, 15, 38, 95], [1, 2, 3, 4, 5]],
      // the interval uses the ease *before* this review (SM-2: I(n) = I(n-1) * EF, then update EF)
      ['Easy x4', [EASY, EASY, EASY, EASY], [1, 6, 16, 45], [1, 2, 3, 4]],
      ['lapse and relearn', [GOOD, GOOD, GOOD, AGAIN, GOOD, GOOD], [1, 6, 15, 1, 1, 6], [1, 2, 3, 0, 1, 2]],
      ['Again never counts', [AGAIN, AGAIN, GOOD], [1, 1, 1], [0, 0, 1]],
    ];
    await atTime(NOON, () => {
      for (const [name, ratings, intervals, reps] of sequences) {
        const states = run(reviewCard, ratings);
        expect(states.map((s) => s.interval), name).toEqual(intervals);
        expect(states.map((s) => s.repetitions), name).toEqual(reps);
        expect(states.map((s) => s.nextReview), name).toEqual(intervals.map((i) => addDays(TODAY, i)));
      }
      // Again keeps the ease (SM-2 only changes it on a pass)
      const easeAfter = run(reviewCard, [EASY, AGAIN]).map((s) => s.easeFactor);
      expect(easeAfter[1]).toBeCloseTo(easeAfter[0], 10);
    });
  });

  test('ease floor 1.3 (Hard over and over)', async () => {
    const { reviewCard } = await loadSrc('anki.js');
    await atTime(NOON, () => {
      const states = run(reviewCard, Array(10).fill(HARD));
      const ease = states.map((s) => Math.round(s.easeFactor * 100) / 100);
      expect(ease).toEqual([2.36, 2.22, 2.08, 1.94, 1.8, 1.66, 1.52, 1.38, 1.3, 1.3]);
      expect(states.map((s) => s.interval)).toEqual([1, 6, 13, 27, 52, 94, 156, 237, 327, 425]);
    });
  });

  test('does not change the state it is given', async () => {
    const { reviewCard } = await loadSrc('anki.js');
    await atTime(NOON, () => {
      const before = { easeFactor: 2.5, interval: 6, repetitions: 2, nextReview: TODAY };
      const copy = { ...before };
      reviewCard(before, EASY);
      expect(before).toEqual(copy);
    });
  });

  test('next review date across month and year ends', async () => {
    const { reviewCard } = await loadSrc('anki.js');
    await atTime('2026-12-31T12:00:00Z', () => {
      expect(reviewCard({ easeFactor: 2.5, interval: 1, repetitions: 1 }, GOOD).nextReview).toBe('2027-01-06');
    });
    await atTime('2028-02-28T12:00:00Z', () => { // leap year
      expect(reviewCard(null, GOOD).nextReview).toBe('2028-02-29');
    });
  });

  // BUG (T-022): src/anki.js addDays() parses the date at *local* midnight and prints it as UTC
  // (toISOString), so east of UTC every next-review date is one day early: a new card rated Good
  // is due again today instead of tomorrow. Fine in the Americas (negative offsets), wrong in
  // Europe/Asia. Local (logged-out) reviews only; the backend computes its own dates.
  test.fixme('next review date is right east of UTC (Asia/Tokyo)', async () => {
    const { reviewCard } = await loadSrc('anki.js');
    const tz = process.env.TZ;
    process.env.TZ = 'Asia/Tokyo';
    try {
      await atTime(`${TODAY}T03:00:00Z`, () => { // 12:00 in Tokyo
        expect(reviewCard(null, GOOD).nextReview).toBe(addDays(TODAY, 1));
      });
    } finally {
      if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz;
    }
  });
});

test.describe('isDue / isNew / getDueCount', () => {
  const card = (anki) => ({ id: 1, front: 'f', back: 'b', anki });
  test('table', async () => {
    const { isDue, isNew, getDueCount } = await loadSrc('anki.js');
    const cases = [
      // name, anki, due, new
      ['never reviewed', null, false, true],
      ['reviewed, due yesterday', { repetitions: 2, nextReview: addDays(TODAY, -1) }, true, false],
      ['reviewed, due today', { repetitions: 1, nextReview: TODAY }, true, false],
      ['reviewed, due tomorrow', { repetitions: 1, nextReview: addDays(TODAY, 1) }, false, false],
      ['failed today (Again), due tomorrow', { repetitions: 0, nextReview: addDays(TODAY, 1) }, false, true],
    ];
    await atTime(NOON, () => {
      for (const [name, anki, due, fresh] of cases) {
        expect(isDue(card(anki)), name).toBe(due);
        expect(isNew(card(anki)), name).toBe(fresh);
      }
      expect(getDueCount(cases.map(([, anki]) => card(anki)))).toBe(2);
      expect(getDueCount([])).toBe(0);
    });
  });
});

test.describe('buildSession', () => {
  const ids = (cards) => cards.map((c) => c.id).sort();
  // Builders: one deck per line (like Anki's DeckAdder / CardAdder)
  const dueCard = (id) => ({ id, front: `Q${id}`, back: `A${id}`, anki: { easeFactor: 2.5, interval: 6, repetitions: 2, nextReview: addDays(TODAY, -1) } });
  const laterCard = (id) => ({ id, front: `Q${id}`, back: `A${id}`, anki: { easeFactor: 2.5, interval: 6, repetitions: 2, nextReview: addDays(TODAY, 2) } });
  const newCard = (id) => ({ id, front: `Q${id}`, back: `A${id}`, anki: null });
  const deck = (id, cards, extra = {}) => ({ id, title: `Deck ${id}`, options: { newPerDay: 20, orderMode: 'random' }, cards, ...extra });

  test("'due' = due cards only; 'study' = due + new up to newPerDay, per deck", async () => {
    const { buildSession } = await loadSrc('anki.js');
    await atTime(NOON, () => {
      const a = deck('A', [dueCard('a1'), laterCard('a2'), newCard('a3'), newCard('a4'), newCard('a5')], { options: { newPerDay: 2, orderMode: 'random' } });
      const b = deck('B', [newCard('b1'), dueCard('b2')], { options: undefined }); // no options -> 20 new
      const c = deck('C', [newCard('c1')], { options: { newPerDay: 0 } });

      expect(ids(buildSession([a, b, c], 'due'))).toEqual(['a1', 'b2']);
      expect(ids(buildSession([a, b, c]))).toEqual(['a1', 'b2']); // default mode
      expect(ids(buildSession([a, b, c], 'study'))).toEqual(['a1', 'a3', 'a4', 'b1', 'b2']); // first 2 new of A, none of C
      expect(buildSession([], 'study')).toEqual([]);
      expect(buildSession([deck('D', [laterCard('d1')])], 'study')).toEqual([]);
    });
  });

  test('each session card carries its deck id and prompt side; decks are not changed', async () => {
    const { buildSession } = await loadSrc('anki.js');
    await atTime(NOON, () => {
      const a = deck('A', [newCard('a1')], { studySettings: { promptSide: 'definition' } });
      const b = deck('B', [dueCard('b1')]);
      const snapshot = JSON.stringify([a, b]);
      const cards = buildSession([a, b], 'study');
      expect(Object.fromEntries(cards.map((c) => [c.id, [c.setId, c.promptSide]]))).toEqual({ a1: ['A', 'definition'], b1: ['B', null] });
      expect(cards.find((c) => c.id === 'a1')).toMatchObject({ front: 'Qa1', back: 'Aa1', anki: null });
      expect(JSON.stringify([a, b])).toBe(snapshot);
    });
  });

  test('random order: every card exactly once, order not fixed', async () => {
    const { buildSession } = await loadSrc('anki.js');
    await atTime(NOON, () => {
      const cards = Array.from({ length: 8 }, (_, i) => newCard(i));
      const orders = new Set();
      for (let i = 0; i < 20; i++) {
        const s = buildSession([deck('A', cards)], 'study');
        expect(ids(s)).toEqual(ids(cards));
        orders.add(s.map((c) => c.id).join());
      }
      expect(orders.size).toBeGreaterThan(1);
    });
  });

  // BUG (T-022): the deck option "Order: Sequential" (SetEditor Options tab, demo deck "Data
  // Structures") is ignored: buildSession always shuffles. Math.random is pinned so the shuffle is
  // deterministic (and not the identity).
  test.fixme("orderMode 'sequential' keeps the deck's card order", async () => {
    const { buildSession } = await loadSrc('anki.js');
    const random = Math.random;
    Math.random = () => 0;
    try {
      await atTime(NOON, () => {
        const cards = [newCard(1), newCard(2), newCard(3), newCard(4)];
        const s = buildSession([deck('A', cards, { options: { newPerDay: 20, orderMode: 'sequential' } })], 'study');
        expect(s.map((c) => c.id)).toEqual([1, 2, 3, 4]);
      });
    } finally {
      Math.random = random;
    }
  });

  // BUG (T-022): a card failed locally (Again: repetitions 0, nextReview tomorrow) is both "due"
  // and "new" once tomorrow comes, so a study session shows it twice. Only local SM-2 state
  // (logged out / review sync failed); backend cards with repetitions 0 have anki = null.
  test.fixme('a card failed yesterday appears once in a study session', async () => {
    const { buildSession, reviewCard } = await loadSrc('anki.js');
    let failed;
    await atTime(NOON, () => { failed = { ...newCard('x'), anki: reviewCard(dueCard('x').anki, AGAIN) }; });
    await atTime(`${addDays(TODAY, 1)}T12:00:00Z`, () => {
      expect(buildSession([deck('A', [failed])], 'study').map((c) => c.id)).toEqual(['x']);
    });
  });
});

test.describe('flashcard API client (src/api/flashcards.js)', () => {
  test('ratings map to backend SM-2 grades: Again 1, Hard 3, Good 4, Easy 5', async () => {
    const { flashcardApi } = await loadSrc('api/flashcards.js');
    const http = await axiosStub();
    http.reset();
    http.reply = () => ({ ease_factor: 2.5, interval_days: 1, repetitions: 1, due_date: TODAY });
    for (const rating of [AGAIN, HARD, GOOD, EASY]) await flashcardApi.reviewCard('card-1', rating);
    expect(http.calls.map((c) => [c.method, c.url, c.data.grade])).toEqual([
      ['post', '/flashcards/cards/card-1/review', 1],
      ['post', '/flashcards/cards/card-1/review', 3],
      ['post', '/flashcards/cards/card-1/review', 4],
      ['post', '/flashcards/cards/card-1/review', 5],
    ]);
  });

  test('the grades keep the frontend and backend SM-2 in step for the first reviews', async () => {
    // Backend computeSM2 ease change for grade g: 0.1 - (5 - g) * (0.08 + (5 - g) * 0.02);
    // frontend for rating r: 0.1 - (3 - r) * (0.08 + (3 - r) * 0.02). Same when g = GRADE_MAP[r] (r >= 1).
    const { reviewCard } = await loadSrc('anki.js');
    const backendDelta = (g) => 0.1 - (5 - g) * (0.08 + (5 - g) * 0.02);
    const grades = { [HARD]: 3, [GOOD]: 4, [EASY]: 5 };
    await atTime(NOON, () => {
      for (const [r, g] of Object.entries(grades)) {
        expect(reviewCard(null, Number(r)).easeFactor - 2.5).toBeCloseTo(backendDelta(g), 10);
      }
    });
  });

  test('normalizeCard / normalizeAnkiResponse', async () => {
    const { normalizeCard, normalizeAnkiResponse } = await loadSrc('api/flashcards.js');
    const row = { card_id: 'c1', term: 'Osmosis', definition: 'Water', ease_factor: '2.36', interval_days: 6, repetitions: 2, due_date: TODAY };
    expect(normalizeCard(row, 's1')).toEqual({
      id: 'c1', front: 'Osmosis', back: 'Water', setId: 's1', promptSide: null,
      anki: { easeFactor: '2.36', interval: 6, repetitions: 2, nextReview: TODAY },
    });
    // never reviewed (or failed: repetitions 0) -> no SM-2 state, i.e. a new card
    expect(normalizeCard({ ...row, repetitions: 0 }, 's1').anki).toBeNull();
    expect(normalizeCard({ ...row, set_study_settings: { prompt_side: 'definition' } }, 's1').promptSide).toBe('definition');
    expect(normalizeAnkiResponse({ ease_factor: 2.6, interval_days: 1, repetitions: 1, due_date: TODAY }))
      .toEqual({ easeFactor: 2.6, interval: 1, repetitions: 1, nextReview: TODAY });
  });

  test('normalizeSet: options from description JSON, folder, settings, counts', async () => {
    const { normalizeSet } = await loadSrc('api/flashcards.js');
    const base = { set_id: 's1', title: 'Bio', description: JSON.stringify({ options: { newPerDay: 5, orderMode: 'sequential' } }), folder_id: 'f1', card_count: 3, due_count: 1 };
    expect(normalizeSet(base)).toEqual({
      id: 's1', title: 'Bio', folderId: 'f1', options: { newPerDay: 5, orderMode: 'sequential' },
      studySettings: { promptSide: null }, cards: [], cardCount: 3, dueCount: 1,
    });
    const cases = [
      ['bad JSON -> default options', { description: '{nope' }, { options: { newPerDay: 20, orderMode: 'random' } }],
      ['no description', { description: null }, { options: { newPerDay: 20, orderMode: 'random' } }],
      ['legacy folderId in description', { folder_id: null, description: '{"folderId":"old"}' }, { folderId: 'old' }],
      ['folder_id wins over legacy', { description: '{"folderId":"old"}' }, { folderId: 'f1' }],
      ['deck prompt side', { study_settings: { prompt_side: 'definition' } }, { studySettings: { promptSide: 'definition' } }],
      ['no counts', { card_count: undefined, due_count: undefined }, { cardCount: null, dueCount: null }],
    ];
    for (const [name, patch, expected] of cases) expect(normalizeSet({ ...base, ...patch }), name).toMatchObject(expected);
    const withCards = normalizeSet({ ...base, cards: [{ card_id: 'c1', term: 't', definition: 'd', repetitions: 0 }] });
    expect(withCards.cards).toEqual([{ id: 'c1', front: 't', back: 'd', setId: 's1', promptSide: null, anki: null }]);
  });

  test('set and card payloads use the backend field names', async () => {
    const { flashcardApi } = await loadSrc('api/flashcards.js');
    const http = await axiosStub();
    http.reset();
    http.reply = (call) => (call.url.endsWith('/cards') ? [] : { set_id: 's1' });
    await flashcardApi.createSet({ title: 'Bio', folderId: 'f1', options: { newPerDay: 5, orderMode: 'random' }, studySettings: { promptSide: 'definition' } });
    await flashcardApi.updateSet('s1', { title: 'Bio 2', options: { newPerDay: 5 } });
    await flashcardApi.addCards('s1', [{ front: 'Q', back: 'A' }]);
    await flashcardApi.updateCard('c1', { front: 'Q2', back: 'A2' });
    await flashcardApi.updateFolder('f1', { title: 'F', color: '#fff' });
    await flashcardApi.moveSet('s1', undefined);
    expect(http.calls.map((c) => [c.method, c.url, c.data])).toEqual([
      ['post', '/flashcards/sets', { title: 'Bio', folder_id: 'f1', description: '{"options":{"newPerDay":5,"orderMode":"random"}}', tags: [], study_settings: { prompt_side: 'definition' } }],
      ['put', '/flashcards/sets/s1', { title: 'Bio 2', folder_id: null, description: '{"options":{"newPerDay":5}}', tags: [], study_settings: { prompt_side: null } }],
      ['post', '/flashcards/sets/s1/cards', [{ term: 'Q', definition: 'A' }]],
      ['put', '/flashcards/cards/c1', { term: 'Q2', definition: 'A2' }],
      ['put', '/flashcards/folders/f1', { title: 'F', color: '#fff', parent_folder_id: null }], // always sent: reparent
      ['patch', '/flashcards/sets/s1/move', { folder_id: null }],
    ]);
  });

  test('flattenFolderTree: flat lists and `children` trees', async () => {
    const { flattenFolderTree } = await loadSrc('api/flashcards.js');
    const flat = [{ folder_id: 'a', title: 'A', color: '#1', parent_folder_id: null }, { folder_id: 'b', title: 'B', color: '#2', parent_folder_id: 'a' }];
    expect(flattenFolderTree(flat)).toEqual([
      { id: 'a', title: 'A', color: '#1', parentFolderId: null },
      { id: 'b', title: 'B', color: '#2', parentFolderId: 'a' },
    ]);
    const nested = [{ id: 'a', title: 'A', children: [{ id: 'b', title: 'B', children: [{ id: 'c', title: 'C' }] }] }];
    expect(flattenFolderTree(nested).map((f) => [f.id, f.parentFolderId])).toEqual([['a', null], ['b', 'a'], ['c', 'b']]);
    expect(flattenFolderTree(null)).toEqual([]);
  });

  // BUG (T-022): GET /flashcards/folders/tree (backend) nests child folders under `subfolders`,
  // but flattenFolderTree only follows `children`, so a logged-in user's subfolders are dropped
  // from the folder list (Study.vue refreshFolderTree) and never shown.
  test.fixme('flattenFolderTree keeps subfolders from the backend tree shape', async () => {
    const { flattenFolderTree } = await loadSrc('api/flashcards.js');
    const backendTree = {
      folders: [{ folder_id: 'a', title: 'A', color: '#1', parent_folder_id: null, sets: [], subfolders: [
        { folder_id: 'b', title: 'B', color: '#2', parent_folder_id: 'a', sets: [], subfolders: [] },
      ] }],
      unorganised_sets: [],
    };
    expect(flattenFolderTree(backendTree).map((f) => [f.id, f.parentFolderId])).toEqual([['a', null], ['b', 'a']]);
  });
});
