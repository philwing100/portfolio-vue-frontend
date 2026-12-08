// T-024: editing a logged-in deck must keep its saved cards. Backend card ids are UUID strings, and
// SetEditor told saved cards from new ones with `id > 0`, which is false for a UUID: every saved
// card was DELETEd on save and edits were never sent (found by T-022's tests). The full deck-editing
// flow is covered in T-022's e2e/flashcards.spec.js; this is the regression on its own.
const { test, expect } = require('./support/fixtures');

const SET_ID = '7d0c1d4e-1111-4e7a-9a63-000000000001';
const card = (n, term, definition) => ({
  card_id: `7d0c1d4e-2222-4e7a-9a63-00000000000${n}`, set_id: SET_ID, user_id: 1, term, definition,
  content_hash: 'x'.repeat(64), ease_factor: '2.50', interval_days: 0, repetitions: 0, due_date: '2026-12-06', last_reviewed: null,
});
const CARDS = [card(1, 'Latency', 'Delay'), card(2, 'Jitter', 'Variation'), card(3, 'MTU', 'Max packet size')];

function fakeDeckApi(mockApi) {
  const json = (route, data, status = 200) => route.fulfill({
    status, contentType: 'application/json', headers: mockApi.cors(), body: JSON.stringify({ success: true, data }),
  });
  const set = { set_id: SET_ID, user_id: 1, title: 'Networks', description: null, tags: [], folder_id: null };
  mockApi.on('GET', `/flashcards/sets/${SET_ID}`, (route) => json(route, { ...set, cards: CARDS }));
  mockApi.on('PUT', `/flashcards/sets/${SET_ID}`, (route, body) => json(route, { ...set, ...body }));
  mockApi.on('POST', `/flashcards/sets/${SET_ID}/cards`, (route, body) => json(route,
    (Array.isArray(body) ? body : [body]).map((c, i) => ({ ...c, card_id: `new-${i}`, set_id: SET_ID })), 201));
  for (const c of CARDS) {
    mockApi.on('PUT', `/flashcards/cards/${c.card_id}`, (route, body) => json(route, { ...c, ...body }));
    mockApi.on('DELETE', `/flashcards/cards/${c.card_id}`, (route) => json(route, null));
  }
}

test('editing a logged-in deck changes, removes and adds cards without deleting the rest', async ({ page, mockApi, login }) => {
  await login();
  fakeDeckApi(mockApi);
  const [latency, jitter, mtu] = CARDS;

  await page.goto(`/study/set/${SET_ID}`);
  await expect(page.getByPlaceholder('Front')).toHaveCount(3);
  await page.getByPlaceholder('Back').nth(0).fill('Delay before a response'); // change Latency
  await expect(page.getByPlaceholder('Front').nth(1)).toHaveValue('Jitter');
  await page.locator('.card-row').nth(1).locator('.icon-btn').click();        // remove Jitter
  await page.getByRole('button', { name: '+ Add Card' }).click();              // add Throughput
  await page.getByPlaceholder('Front').last().fill('Throughput');
  await page.getByPlaceholder('Back').last().fill('Work per second');
  await page.locator('.save-btn').click();

  await expect.poll(() => mockApi.calls(`/flashcards/sets/${SET_ID}/cards`, 'POST').length).toBe(1);
  const deletes = mockApi.requests.filter((r) => r.method === 'DELETE' && r.path.startsWith('/flashcards/cards/'));
  expect(deletes.map((r) => r.path)).toEqual([`/flashcards/cards/${jitter.card_id}`]);
  // updates are sent after the add finishes, so wait for them too
  await expect.poll(() => mockApi.calls(`/flashcards/cards/${latency.card_id}`, 'PUT').length).toBe(1);
  expect(mockApi.calls(`/flashcards/cards/${mtu.card_id}`, 'PUT')).toHaveLength(0); // unchanged: not re-sent
  const added = mockApi.calls(`/flashcards/sets/${SET_ID}/cards`, 'POST')[0].body;
  expect((Array.isArray(added) ? added : [added]).map((c) => c.term)).toEqual(['Throughput']);
});
