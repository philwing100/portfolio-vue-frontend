// T-022: flashcard UI: deck editor (create / edit / import / delete), study session (flip, rate by
// button and key, summary), deck / ANKI All / folder study, folders, and logged-out local decks.
// Backend: the in-browser fake in e2e/support/mock-flashcards.js (backend shapes).
const { test, expect } = require('./support/fixtures');

// Visible tiles with exactly this title (Study.vue is kept alive, so hidden copies exist).
const exact = (text) => new RegExp(`^\\s*${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`);
const tile = (page, title) => page.locator('.set-card').filter({ visible: true, has: page.locator('.set-title', { hasText: exact(title) }) });
const folderTile = (page, title) => page.locator('.folder-card').filter({ visible: true, has: page.locator('.folder-title', { hasText: exact(title) }) });
const front = (page) => page.locator('.card-front .card-content');
const progress = (page) => page.locator('.progress-text');
const ratingButtons = (page) => page.locator('.rating-btn');
// Ratings go through the offline review queue (T-019): POST /flashcards/reviews with one entry per
// rating, each with its own id; the queue may resend an entry, so count each id once. The legacy
// per-card endpoint is still counted in case a path uses it.
const reviewCalls = (mockApi) => {
  const seen = new Set();
  const out = [];
  mockApi.requests.filter((r) => r.method === 'POST').forEach((r) => {
    if (r.path === '/flashcards/reviews') {
      ((r.body && r.body.reviews) || []).forEach((e) => {
        if (seen.has(e.id)) return;
        seen.add(e.id);
        out.push({ cardId: e.card_id, grade: e.grade });
      });
    } else if (/^\/flashcards\/cards\/[^/]+\/review$/.test(r.path)) {
      out.push({ cardId: r.path.split('/')[3], grade: r.body.grade });
    }
  });
  return out;
};

/** Flip the current card and rate it with a key (1-4); returns the card's front text. */
async function answerWithKey(page, key) {
  await expect(front(page)).not.toHaveText('');
  const text = await front(page).textContent();
  await page.keyboard.press('Space');
  await expect(ratingButtons(page)).toHaveCount(4);
  await page.keyboard.press(key);
  await expect(ratingButtons(page)).toHaveCount(0); // rated: next card (or the summary) is showing
  return text.trim();
}

const deckOptions = (newPerDay) => JSON.stringify({ options: { newPerDay, orderMode: 'random' } });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('study-anki-info-dismissed', '1'));
});

test.describe('logged in', () => {
  test.beforeEach(async ({ login }) => { await login(); });

  test('create a deck: title, typed cards and imported cards are saved to the backend', async ({ page, mockApi }) => {
    await page.goto('/study');
    await page.locator('.add-tile', { hasText: 'New Set' }).click();
    await expect(page).toHaveURL(/\/study\/set\/new$/);

    await page.locator('.text-input').first().fill('Spanish');
    await page.getByRole('button', { name: '+ Add Card' }).click();
    await page.getByPlaceholder('Front').first().fill('Hello');
    await page.getByPlaceholder('Back').first().fill('Hola');

    await page.locator('.tab-trigger', { hasText: 'Import / Export' }).click();
    await page.locator('.bulk-textarea').fill('Goodbye\tAdiós\nThank you\tGracias\n');
    await expect(page.locator('.import-btn')).toContainText('2 cards');
    await page.locator('.import-btn').click();
    await page.locator('.tab-trigger', { hasText: 'Cards' }).click();
    await expect(page.getByPlaceholder('Front')).toHaveCount(3);

    await page.locator('.save-btn').click();
    await expect(page).toHaveURL(/\/study$/);

    await expect.poll(() => mockApi.flashcards.cards.map((c) => [c.term, c.definition]))
      .toEqual([['Hello', 'Hola'], ['Goodbye', 'Adiós'], ['Thank you', 'Gracias']]);
    const created = mockApi.calls('/flashcards/sets', 'POST')[0].body;
    expect(created).toMatchObject({ title: 'Spanish', folder_id: null, study_settings: { prompt_side: null } });
    expect(JSON.parse(created.description).options).toEqual({ newPerDay: 20, orderMode: 'random' });
    expect(mockApi.flashcards.sets.map((s) => s.title)).toEqual(['Spanish']);
    await expect(tile(page, 'Spanish')).toBeVisible();
  });

  test('a deck needs a title; empty card rows are dropped', async ({ page, mockApi }) => {
    await page.goto('/study/set/new');
    await page.getByRole('button', { name: '+ Add Card' }).click();
    await page.getByPlaceholder('Front').first().fill('Orphan');
    await page.locator('.save-btn').click();
    await expect(page).toHaveURL(/\/study\/set\/new$/); // nothing happens without a title
    expect(mockApi.calls('/flashcards/sets', 'POST')).toHaveLength(0);

    await page.locator('.text-input').first().fill('Deck');
    await page.getByRole('button', { name: '+ Add Card' }).click(); // left empty
    await page.locator('.save-btn').click();
    await expect.poll(() => mockApi.flashcards.cards.map((c) => c.term)).toEqual(['Orphan']);
  });

  // BUG (T-022, data loss): saving an edit to a logged-in deck deletes all of its existing cards.
  // SetEditor._syncToBackend tells saved cards from new ones with `c.id > 0` / `c.id < 0`, but
  // backend card ids are UUID strings ('uuid' > 0 is false), so every original card is treated as
  // removed (DELETE /flashcards/cards/:id) and edited cards are never PUT. Only new cards survive.
  test.fixme('edit a deck: rename, change, remove and add cards', async ({ page, mockApi }) => {
    const set = mockApi.flashcards.addSet({
      title: 'Networks',
      cards: [{ term: 'Latency', definition: 'Delay' }, { term: 'Jitter', definition: 'Variation' }, { term: 'MTU', definition: 'Max packet size' }],
    });
    const [latency, jitter] = mockApi.flashcards.cards;

    await page.goto(`/study/set/${set.set_id}`);
    await expect(page.getByPlaceholder('Front')).toHaveCount(3);
    await page.locator('.text-input').first().fill('Networking');
    await page.getByPlaceholder('Back').nth(0).fill('Delay before a response');
    await expect(page.getByPlaceholder('Front').nth(1)).toHaveValue('Jitter');
    await page.locator('.card-row').nth(1).locator('.icon-btn').click();
    await page.getByRole('button', { name: '+ Add Card' }).click();
    await page.getByPlaceholder('Front').last().fill('Throughput');
    await page.getByPlaceholder('Back').last().fill('Work per second');
    await page.locator('.save-btn').click();
    await expect(page).toHaveURL(/\/study$/);

    await expect.poll(() => mockApi.flashcards.cards.map((c) => [c.term, c.definition])).toEqual([
      ['Latency', 'Delay before a response'], ['MTU', 'Max packet size'], ['Throughput', 'Work per second'],
    ]);
    expect(mockApi.flashcards.set(set.set_id).title).toBe('Networking');
    expect(mockApi.calls(`/flashcards/cards/${latency.card_id}`, 'PUT')).toHaveLength(1);
    expect(mockApi.calls(`/flashcards/cards/${jitter.card_id}`, 'DELETE')).toHaveLength(1);
    expect(mockApi.calls(`/flashcards/sets/${set.set_id}/cards`, 'POST')[0].body).toEqual([{ term: 'Throughput', definition: 'Work per second' }]);
    // the unchanged card is not re-sent
    expect(mockApi.requests.filter((r) => r.method === 'PUT' && r.path.startsWith('/flashcards/cards/'))).toHaveLength(1);
  });

  test('delete a deck from its editor', async ({ page, mockApi }) => {
    const set = mockApi.flashcards.addSet({ title: 'Old deck', cards: [{ term: 'a', definition: 'b' }] });
    await page.goto(`/study/set/${set.set_id}`);
    await page.locator('.delete-btn').click();
    await page.getByTestId('confirm-ok').click();
    await expect(page).toHaveURL(/\/study$/);
    expect(mockApi.calls(`/flashcards/sets/${set.set_id}`, 'DELETE')).toHaveLength(1);
    await expect(tile(page, 'Old deck')).toHaveCount(0);
  });

  test('study session: keys do nothing before the flip; flip, rate by key and button, summary', async ({ page, mockApi }) => {
    mockApi.flashcards.addSet({
      title: 'Biology',
      cards: ['Osmosis', 'Mitosis', 'Enzyme', 'Neuron'].map((term) => ({ term, definition: `${term} definition` })),
    });
    const idOf = (term) => mockApi.flashcards.cards.find((c) => c.term === term).card_id;

    await page.goto('/study');
    await tile(page, 'Biology').click();
    await expect(page).toHaveURL(/\/study\/session$/);
    await expect(progress(page)).toHaveText('1 / 4');
    await expect(ratingButtons(page)).toHaveCount(0);
    await expect(page.locator('.flip-hint')).toBeVisible();

    // Before the flip, rating keys do nothing
    await page.keyboard.press('3');
    await expect(progress(page)).toHaveText('1 / 4');
    expect(reviewCalls(mockApi)).toHaveLength(0);

    const seen = [];
    seen.push(await answerWithKey(page, '1')); // Again
    await expect(progress(page)).toHaveText('2 / 4');
    seen.push(await answerWithKey(page, '2')); // Hard
    await expect(progress(page)).toHaveText('3 / 4');

    // Click the card to flip, click the buttons to rate
    for (const label of ['Good', 'Easy']) {
      seen.push((await front(page).textContent()).trim());
      await page.locator('.card-area').click();
      await page.locator('.rating-btn', { hasText: label }).click();
      await expect(ratingButtons(page)).toHaveCount(0);
    }

    await expect(page.locator('.summary-title')).toHaveText('Session Complete');
    await expect(page.locator('.summary-sub')).toHaveText('4 cards reviewed');
    for (const label of ['Again', 'Hard', 'Good', 'Easy']) {
      await expect(page.locator('.summary-cell', { hasText: label }).locator('.summary-count')).toHaveText('1');
    }
    expect(new Set(seen).size).toBe(4);
    // Again/Hard/Good/Easy -> backend grades 1/3/4/5, for the card that was on screen
    expect(reviewCalls(mockApi)).toEqual(seen.map((term, i) => ({ cardId: idOf(term), grade: [1, 3, 4, 5][i] })));

    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/study$/);
  });

  test('Escape and ✕ End leave the session without rating', async ({ page, mockApi }) => {
    mockApi.flashcards.addSet({ title: 'Deck', cards: [{ term: 'a', definition: 'b' }, { term: 'c', definition: 'd' }] });
    await page.goto('/study');
    await tile(page, 'Deck').click();
    await expect(progress(page)).toHaveText('1 / 2');
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/\/study$/);

    await tile(page, 'Deck').click();
    await page.getByRole('button', { name: '✕ End' }).click();
    await expect(page).toHaveURL(/\/study$/);
    expect(reviewCalls(mockApi)).toHaveLength(0);
  });

  // BUG (being fixed in T-024, fix/T-024-smoke-test-bugs): opening /study/session with no session
  // (e.g. reloading mid-session) redirects to /study, but StudySession.vue still renders once with a
  // null card (TypeError in FlashcardDisplay) and the Study page ends up rendered twice
  // (two .study-page roots, every tile doubled).
  test.fixme('reloading a session goes back to a single Study page', async ({ page, mockApi }) => {
    mockApi.flashcards.addSet({ title: 'Deck', cards: [{ term: 'a', definition: 'b' }] });
    await page.goto('/study/session');
    await expect(page).toHaveURL(/\/study$/);
    await expect(tile(page, 'Deck')).toBeVisible();
    await expect(page.locator('.study-page')).toHaveCount(1);
  });

  test('a deck session has its due cards plus new cards up to the deck limit', async ({ page, mockApi }) => {
    const set = mockApi.flashcards.addSet({
      title: 'Capitals',
      cards: [
        { term: 'Due', definition: 'x', due: true },
        { term: 'Later', definition: 'x', later: true },
        { term: 'New 1', definition: 'x' }, { term: 'New 2', definition: 'x' }, { term: 'New 3', definition: 'x' },
      ],
    });
    set.description = deckOptions(2);

    await page.goto('/study');
    await tile(page, 'Capitals').click();
    await expect(progress(page)).toHaveText('1 / 3');
    const seen = [];
    for (let i = 0; i < 3; i++) seen.push(await answerWithKey(page, '3'));
    expect(seen.sort()).toEqual(['Due', 'New 1', 'New 2']);
    await expect(page.locator('.summary-sub')).toHaveText('3 cards reviewed');
  });

  test('ANKI All shows the number of due cards', async ({ page, mockApi }) => {
    mockApi.flashcards.addSet({ title: 'A', cards: [{ term: 'Due A', definition: 'x', due: true }, { term: 'New A', definition: 'x' }, { term: 'Later A', definition: 'x', later: true }] });
    mockApi.flashcards.addSet({ title: 'B', cards: [{ term: 'Due B', definition: 'x', due: true }] });
    await page.goto('/study');
    await expect(page.locator('.anki-badge')).toHaveText('2');

    mockApi.flashcards.cards.forEach((c) => { c.repetitions = 0; }); // nothing due -> disabled
    await page.reload();
    await expect(page.getByRole('button', { name: /ANKI All/ })).toBeDisabled();
  });

  // BUG (T-022): logged in, ANKI All studies every card: Study.vue startAnkiAll uses
  // GET /flashcards/cards/all (every card, due or not, new included) and doesn't filter, although
  // the badge counts only due cards ("launches a session with only due cards", CLAUDE.md).
  test.fixme('ANKI All studies only the due cards', async ({ page, mockApi }) => {
    mockApi.flashcards.addSet({ title: 'A', cards: [{ term: 'Due A', definition: 'x', due: true }, { term: 'New A', definition: 'x' }, { term: 'Later A', definition: 'x', later: true }] });
    mockApi.flashcards.addSet({ title: 'B', cards: [{ term: 'Due B', definition: 'x', due: true }] });
    await page.goto('/study');
    await page.getByRole('button', { name: /ANKI All/ }).click();
    await expect(progress(page)).toHaveText('1 / 2');
  });

  test('folders: create one, open it, add a deck inside, study it, delete the folder', async ({ page, mockApi }) => {
    await page.goto('/study');
    await page.locator('.add-tile', { hasText: 'New Folder' }).click();
    await page.locator('.modal-content .text-input, .text-input').last().fill('Languages');
    await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
    await expect(folderTile(page, 'Languages')).toBeVisible();
    await expect.poll(() => mockApi.flashcards.folders.map((f) => f.title)).toEqual(['Languages']);
    const folderId = mockApi.flashcards.folders[0].folder_id;
    expect(mockApi.calls('/flashcards/folders', 'POST')[0].body).toEqual({ title: 'Languages', color: '#4CAF50', parent_folder_id: null });

    await folderTile(page, 'Languages').click();
    await expect(page).toHaveURL(new RegExp(`/study/folder/${folderId}$`));
    await expect(page.locator('.breadcrumb')).toContainText('Languages');

    await page.locator('.add-tile', { hasText: 'New Set' }).click();
    await expect(page).toHaveURL(new RegExp(`/study/set/new\\?folderId=${folderId}$`));
    await page.locator('.text-input').first().fill('Spanish');
    await page.getByRole('button', { name: '+ Add Card' }).click();
    await page.getByPlaceholder('Front').first().fill('Hello');
    await page.getByPlaceholder('Back').first().fill('Hola');
    await page.locator('.save-btn').click();
    await expect.poll(() => mockApi.flashcards.sets.map((s) => [s.title, s.folder_id])).toEqual([['Spanish', folderId]]);

    await page.goto(`/study/folder/${folderId}`);
    await tile(page, 'Spanish').click();
    expect(await answerWithKey(page, '3')).toBe('Hello');
    await expect(page.locator('.summary-sub')).toHaveText('1 card reviewed');

    await page.goto('/study');
    await folderTile(page, 'Languages').locator('.context-default-trigger').click();
    await folderTile(page, 'Languages').locator('.context-item', { hasText: 'Delete' }).click();
    await page.getByTestId('confirm-ok').click();
    await expect(folderTile(page, 'Languages')).toHaveCount(0);
    expect(mockApi.calls(`/flashcards/folders/${folderId}`, 'DELETE')).toHaveLength(1);
    await expect(tile(page, 'Spanish')).toBeVisible(); // its deck moves to the top level
  });

  // BUG (T-022): ANKI All inside a folder does nothing when logged in. GET /study/folder/:id answers
  // { due: [...], new: [...] }, but Study.vue startAnkiAll expects an array or `.cards`, so it
  // gets no cards and never starts the session.
  test.fixme('ANKI All inside a folder studies that folder\'s due cards', async ({ page, mockApi }) => {
    const f = mockApi.flashcards.addFolder({ title: 'Languages' });
    mockApi.flashcards.addSet({ title: 'Spanish', folderId: f.folder_id, cards: [{ term: 'Hello', definition: 'Hola', due: true }] });
    mockApi.flashcards.addSet({ title: 'Elsewhere', cards: [{ term: 'Stack', definition: 'LIFO', due: true }] });
    await page.goto(`/study/folder/${f.folder_id}`);
    await expect(page.locator('.anki-badge')).toHaveText('1');
    await page.getByRole('button', { name: /ANKI All/ }).click();
    await expect(page).toHaveURL(/\/study\/session$/);
    expect(await answerWithKey(page, '3')).toBe('Hello');
  });

  // BUG (T-022): subfolders never show when logged in: flattenFolderTree (src/api/flashcards.js)
  // follows `children`, the backend tree uses `subfolders` (see flashcard-scheduling-unit.spec.js).
  test.fixme('a subfolder shows inside its parent folder', async ({ page, mockApi }) => {
    const lang = mockApi.flashcards.addFolder({ title: 'Languages' });
    mockApi.flashcards.addFolder({ title: 'Spanish verbs', parentFolderId: lang.folder_id });
    await page.goto(`/study/folder/${lang.folder_id}`);
    await expect(folderTile(page, 'Spanish verbs')).toBeVisible();
  });

  // BUG (T-022): logged in, deck tiles say "0 cards" and never show the "N new" badge: SetCard.vue
  // counts set.cards, but the folder view loads decks without cards (it sends card_count, which
  // normalizeSet keeps as cardCount, unused).
  test.fixme('a deck tile shows how many cards it has', async ({ page, mockApi }) => {
    mockApi.flashcards.addSet({ title: 'Biology', cards: [{ term: 'a', definition: 'b' }, { term: 'c', definition: 'd' }] });
    await page.goto('/study');
    await expect(tile(page, 'Biology')).toContainText('2 cards');
    await expect(tile(page, 'Biology')).toContainText('2 new');
  });
});

test.describe('logged out (local decks)', () => {
  test('a deck is saved locally, never sent to the API, and can be reopened for editing', async ({ page, mockApi }) => {
    await page.goto('/study/set/new');
    await page.locator('.text-input').first().fill('Offline deck');
    await page.getByRole('button', { name: '+ Add Card' }).click();
    await page.getByPlaceholder('Front').first().fill('Hello');
    await page.getByPlaceholder('Back').first().fill('Hola');
    await page.locator('.save-btn').click();
    await expect(page).toHaveURL(/\/study$/);
    await expect(tile(page, 'Offline deck')).toBeVisible();

    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('study-data')).sets.find((s) => s.title === 'Offline deck'));
    expect(stored).toMatchObject({ title: 'Offline deck', folderId: null, options: { newPerDay: 20, orderMode: 'random' } });
    expect(mockApi.requests.filter((r) => r.path.startsWith('/flashcards'))).toHaveLength(0);
  });

  // BUG (T-022): a deck made while logged out loses its cards: SetEditor._saveLocally and
  // Study.persist strip `cards` from localStorage ("cards are never cached", commit eb480a0), and
  // Study.loadFromLocalStorage resets them to [] - so the deck can't be studied, even right after
  // saving, and its cards are gone after a reload.
  test.fixme('a deck made while logged out can be studied, and rating uses local SM-2', async ({ page, mockApi }) => {
    await page.goto('/study/set/new');
    await page.locator('.text-input').first().fill('Offline deck');
    await page.getByRole('button', { name: '+ Add Card' }).click();
    await page.getByPlaceholder('Front').first().fill('Hello');
    await page.getByPlaceholder('Back').first().fill('Hola');
    await page.locator('.save-btn').click();
    await expect(tile(page, 'Offline deck')).toContainText('1 card');

    await tile(page, 'Offline deck').click();
    await expect(page).toHaveURL(/\/study\/session$/);
    expect(await answerWithKey(page, '3')).toBe('Hello');
    await expect(page.locator('.summary-sub')).toHaveText('1 card reviewed');
    expect(mockApi.requests.filter((r) => r.path.startsWith('/flashcards'))).toHaveLength(0);
  });

  test('first visit shows the demo folders', async ({ page }) => {
    await page.goto('/study');
    await expect(folderTile(page, 'Languages')).toBeVisible();
    await expect(folderTile(page, 'Computer Science')).toBeVisible();
    await expect(page.getByRole('button', { name: /ANKI All/ })).toBeDisabled(); // nothing due yet
  });

  // BUG (being fixed in T-024, fix/T-024-smoke-test-bugs): logged-out folders are always empty:
  // local folders and decks have numeric ids, the route param is a string, and Study.vue compares
  // them with === (visibleSets / visibleFolders), so /study/folder/1 shows no decks (the demo
  // "Spanish Vocabulary" can't be reached).
  test.fixme('logged out: opening a demo folder shows its deck', async ({ page }) => {
    await page.goto('/study');
    await folderTile(page, 'Languages').click();
    await expect(page).toHaveURL(/\/study\/folder\/1$/);
    await expect(tile(page, 'Spanish Vocabulary')).toBeVisible();
  });
});
