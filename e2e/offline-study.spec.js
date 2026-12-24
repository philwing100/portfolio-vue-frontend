// T-019: offline study. Reviews go into a persistent queue (localStorage 'study-review-queue')
// with their review time and are sent when the backend is reachable again; a deck kept offline
// (IndexedDB) can be studied without a connection. Fake backend: e2e/support/mock-review-queue.js.
const { test, expect } = require('./support/fixtures');
const { makeSet, installDeckBackend, blockApi, goOffline, goOnline, storedQueue } = require('./support/mock-review-queue');

const status = (page) => page.getByTestId('study-sync-status');
const deckTile = (page, title) => page.locator('.set-card', { hasText: title });

async function rateAll(page, count, key = '3') {
  for (let i = 0; i < count; i++) {
    await expect(page.locator('.progress-text')).toHaveText(`${i + 1} / ${count}`);
    await page.keyboard.press('Space');
    await expect(page.locator('.rating-btn').first()).toBeVisible();
    await page.keyboard.press(key);
  }
  await expect(page.getByText('Session Complete')).toBeVisible();
}

async function keepOffline(page, title) {
  await deckTile(page, title).locator('.context-default-trigger').click();
  await page.getByRole('button', { name: 'Keep offline' }).click();
  await expect(page.getByTestId('study-notice')).toContainText(`"${title}" is kept on this device`);
  await expect(deckTile(page, title).locator('.badge-offline')).toBeVisible();
}

test.describe('offline study (T-019)', () => {
  test('reviews made while the backend is unreachable survive a reload and reach it with their original times', async ({ page, mockApi, login }) => {
    await login();
    const set = makeSet('Networks', [['Latency', 'Delay'], ['Jitter', 'Variation'], ['MTU', 'Max packet size']]);
    const backend = installDeckBackend(mockApi, { sets: [set] });

    await page.goto('/study');
    await deckTile(page, 'Networks').click();
    await expect(page.locator('.progress-text')).toHaveText('1 / 3');

    const unblock = await blockApi(page);
    await rateAll(page, 3);
    await expect(status(page)).toHaveAttribute('aria-label', '3 reviews waiting to sync');

    const queued = await storedQueue(page);
    expect(queued).toHaveLength(3);
    expect(queued.map((e) => e.grade)).toEqual([4, 4, 4]);
    expect(new Set(queued.map((e) => e.cardId))).toEqual(new Set(set.cards.map((c) => c.card_id)));

    // Reload with the backend still unreachable: the reviews are still there.
    await page.goto('/study');
    await expect(status(page)).toHaveAttribute('aria-label', '3 reviews waiting to sync');
    expect(await storedQueue(page)).toEqual(queued);
    expect(backend.reviews).toHaveLength(0);

    // Back: "sync now" sends them in order with their ids and original times.
    await unblock();
    await status(page).getByRole('button', { name: 'Sync reviews now' }).click();
    await expect(status(page)).toHaveAttribute('aria-label', 'All reviews synced');
    expect(backend.reviews.map((r) => [r.id, r.card_id, r.reviewed_at]))
      .toEqual(queued.map((e) => [e.id, e.cardId, e.reviewedAt]));
    expect(await storedQueue(page)).toEqual([]);
    // Due dates come from the review time: a new card rated Good is due the day after it was reviewed.
    for (const e of queued) {
      const due = new Date(e.reviewedAt);
      due.setDate(due.getDate() + 1);
      expect(backend.card(e.cardId).due_date).toBe(due.toISOString().slice(0, 10));
    }
    await expect(status(page)).toBeHidden({ timeout: 10_000 });
  });

  test('going offline mid-session shows the waiting count, and the queue is sent when the connection returns', async ({ page, mockApi, login }) => {
    await login();
    const set = makeSet('Biology', [['Cell', 'Unit of life'], ['DNA', 'Genetic code']]);
    const backend = installDeckBackend(mockApi, { sets: [set] });

    await page.goto('/study');
    await deckTile(page, 'Biology').click();
    await expect(page.locator('.progress-text')).toHaveText('1 / 2');

    await goOffline(page);
    await expect(status(page)).toHaveAttribute('aria-label', 'Offline');
    await rateAll(page, 2, '4'); // Easy
    await expect(status(page)).toHaveAttribute('aria-label', 'Offline · 2 reviews waiting to sync');
    await expect(status(page)).toHaveAttribute('data-pending', '2');
    expect(backend.batchCalls).toHaveLength(0);

    await goOnline(page); // the 'online' event sends the queue, nothing to click
    await expect(status(page)).toHaveAttribute('aria-label', 'All reviews synced');
    expect(backend.reviews.map((r) => r.grade)).toEqual([5, 5]);
    expect(backend.batchCalls).toHaveLength(1);
    expect(await storedQueue(page)).toEqual([]);
  });

  test('a deck kept offline starts a session with no connection; its copy is refreshed after the queue is sent', async ({ page, mockApi, login }) => {
    await login();
    const kept = makeSet('Spanish', [['Hola', 'Hello'], ['Adiós', 'Goodbye'], ['Gracias', 'Thanks']]);
    const other = makeSet('French', [['Bonjour', 'Hello']]);
    const backend = installDeckBackend(mockApi, { sets: [kept, other] });

    await page.goto('/study');
    await keepOffline(page, 'Spanish');
    // The menu now offers to remove it instead.
    await deckTile(page, 'Spanish').locator('.context-default-trigger').click();
    await expect(page.getByRole('button', { name: 'Remove offline copy' })).toBeVisible();
    await page.keyboard.press('Escape');
    await page.locator('.breadcrumb').click(); // close the menu

    // Reload, then lose the connection completely.
    await page.goto('/study');
    await expect(deckTile(page, 'Spanish').locator('.badge-offline')).toBeVisible();
    await goOffline(page);
    const getsBefore = mockApi.calls(`/flashcards/sets/${kept.set_id}`, 'GET').length;

    await deckTile(page, 'Spanish').click();
    await expect(page.locator('.progress-text')).toHaveText('1 / 3');
    await expect(page.locator('.session-title')).toHaveText('Spanish');
    await rateAll(page, 3);
    await expect(status(page)).toHaveAttribute('aria-label', 'Offline · 3 reviews waiting to sync');
    await page.getByRole('button', { name: 'Back to Study' }).click();

    // The offline copy already holds the reviews: studying it again offline finds nothing new or due.
    await deckTile(page, 'Spanish').click();
    await expect(page.getByTestId('study-notice')).toContainText('Nothing to study in "Spanish" right now');
    await expect(page).toHaveURL(/\/study$/);

    // A deck that isn't kept explains why it can't open.
    await deckTile(page, 'French').click();
    await expect(page.getByTestId('study-notice')).toContainText('"French" can\'t be loaded without a connection');
    await expect(page).toHaveURL(/\/study$/);

    // Reconnect: the queue goes first, then the kept deck is downloaded again.
    await goOnline(page);
    await expect(status(page)).toHaveAttribute('aria-label', 'All reviews synced');
    expect(backend.reviews).toHaveLength(3);
    await expect.poll(() => mockApi.calls(`/flashcards/sets/${kept.set_id}`, 'GET').length).toBeGreaterThan(getsBefore);
    const order = mockApi.requests
      .filter((r) => r.path === '/flashcards/reviews' || r.path === `/flashcards/sets/${kept.set_id}`)
      .map((r) => r.path);
    expect(order.lastIndexOf('/flashcards/reviews')).toBeLessThan(order.lastIndexOf(`/flashcards/sets/${kept.set_id}`));
    const copy = await page.evaluate(async (id) => new Promise((resolve) => {
      const req = indexedDB.open('portfolio-study-offline');
      req.onsuccess = () => {
        const get = req.result.transaction('decks').objectStore('decks').get(id);
        get.onsuccess = () => resolve(get.result);
      };
    }), kept.set_id);
    expect(copy.cards.map((c) => c.anki && c.anki.repetitions)).toEqual([1, 1, 1]);
    expect(copy.cards.map((c) => c.anki.nextReview)).toEqual(kept.cards.map((c) => c.due_date));

    // Removing the offline copy.
    await deckTile(page, 'Spanish').locator('.context-default-trigger').click();
    await page.getByRole('button', { name: 'Remove offline copy' }).click();
    await expect(page.getByTestId('study-notice')).toContainText('Removed the offline copy of "Spanish"');
    await expect(deckTile(page, 'Spanish').locator('.badge-offline')).toHaveCount(0);
  });

  test('studying a kept deck online updates its copy from the review results without re-downloading it per card', async ({ page, mockApi, login }) => {
    await login();
    const set = makeSet('Geography', [['Paris', 'France'], ['Rome', 'Italy']]);
    const backend = installDeckBackend(mockApi, { sets: [set] });

    await page.goto('/study');
    await keepOffline(page, 'Geography');
    const gets = () => mockApi.calls(`/flashcards/sets/${set.set_id}`, 'GET').length;
    const before = gets();
    await deckTile(page, 'Geography').click();
    await expect(page.locator('.progress-text')).toHaveText('1 / 2');
    // Another device changes the cards after the session loaded: the server's results (ease
    // 2.0 -> 2.1) differ from local SM-2 on the copy (2.5 -> 2.6), so we can tell which was stored.
    set.cards.forEach((c) => { backend.card(c.card_id).ease_factor = '2.00'; });
    await rateAll(page, 2, '4');
    await expect(status(page)).toHaveAttribute('aria-label', 'All reviews synced');
    expect(backend.reviews).toHaveLength(2);
    expect(gets()).toBe(before + 1); // only the fetch that started the session (it also refreshed the copy)
    await expect.poll(() => page.evaluate(async (id) => new Promise((resolve) => {
      const req = indexedDB.open('portfolio-study-offline');
      req.onsuccess = () => {
        const get = req.result.transaction('decks').objectStore('decks').get(id);
        get.onsuccess = () => resolve(get.result.cards.map((c) => c.anki && c.anki.ease_factor === undefined && c.anki.easeFactor));
      };
    }), set.set_id)).toEqual([2.1, 2.1]);
  });

  test('a lost response is retried with the same ids, and the backend applies each review once', async ({ page, mockApi, login }) => {
    await login();
    const set = makeSet('Chemistry', [['H', 'Hydrogen'], ['He', 'Helium']]);
    const backend = installDeckBackend(mockApi, { sets: [set] });
    backend.loseResponses = 1; // the first batch is applied but its response never arrives

    await page.goto('/study');
    await deckTile(page, 'Chemistry').click();
    await expect(page.locator('.progress-text')).toHaveText('1 / 2'); // the session is up before keys are pressed
    await page.keyboard.press('Space');
    await expect(page.locator('.rating-btn').first()).toBeVisible();
    await page.keyboard.press('3');
    await expect(status(page)).toHaveAttribute('aria-label', '1 review waiting to sync');
    expect(backend.reviews).toHaveLength(1);
    const [firstCall] = backend.batchCalls;

    await status(page).getByRole('button', { name: 'Sync reviews now' }).click();
    await expect(status(page)).toHaveAttribute('aria-label', 'All reviews synced');
    expect(backend.batchCalls[1].reviews[0].id).toBe(firstCall.reviews[0].id);
    expect(backend.reviews).toHaveLength(1); // the retry was a duplicate
    expect(backend.card(firstCall.reviews[0].card_id).repetitions).toBe(1);
  });

  for (const mode of ['no-batch', 'migration-missing']) {
    test(`a backend without the batch endpoint (${mode}) gets the reviews one by one`, async ({ page, mockApi, login }) => {
      await login();
      const set = makeSet(`Legacy ${mode}`, [['One', '1'], ['Two', '2']]);
      const backend = installDeckBackend(mockApi, { sets: [set] });
      backend.mode = mode;

      await page.goto('/study');
      await deckTile(page, `Legacy ${mode}`).click();
      await rateAll(page, 2, '1'); // Again
      await expect(status(page)).toHaveAttribute('aria-label', 'All reviews synced');
      expect(backend.legacyCalls.map((c) => c.body)).toEqual([{ grade: 1 }, { grade: 1 }]);
      expect(await storedQueue(page)).toEqual([]);
    });
  }

  test('a review of a card deleted on the server is dropped instead of retried forever', async ({ page, mockApi, login }) => {
    await login();
    const set = makeSet('Physics', [['F', 'ma'], ['E', 'mc²']]);
    const backend = installDeckBackend(mockApi, { sets: [set] });

    await page.goto('/study');
    await deckTile(page, 'Physics').click();
    await expect(page.locator('.progress-text')).toHaveText('1 / 2');
    await goOffline(page);
    await rateAll(page, 2);
    backend.deleteCard((await storedQueue(page))[0].cardId);
    await goOnline(page);
    await expect(status(page)).toHaveAttribute('aria-label', 'All reviews synced');
    expect(backend.reviews).toHaveLength(1);
    expect(await storedQueue(page)).toEqual([]);
    await expect(status(page)).toHaveAttribute('title', /1 review could not be applied/);
  });

  test('signed out: study works locally and nothing is queued', async ({ page }) => {
    await page.goto('/study/folder/1'); // the sample decks (first visit, before anything is saved)
    await page.locator('.set-card').first().click();
    await expect(page.locator('.progress-text')).toHaveText(/^1 \/ \d+$/);
    await page.keyboard.press('Space');
    await expect(page.locator('.rating-btn').first()).toBeVisible(); // the rating below really happens
    await page.keyboard.press('3');
    await expect(page.locator('.progress-text')).toHaveText(/^2 \/ \d+$/);
    await expect(status(page)).toHaveCount(0);
    expect(await storedQueue(page)).toEqual([]);
    await page.goto('/study/folder/1');
    await page.locator('.set-card').first().locator('.context-default-trigger').click();
    await expect(page.getByRole('button', { name: 'Keep offline' })).toHaveCount(0);
  });
});
