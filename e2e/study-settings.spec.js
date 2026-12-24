// T-017: per-deck study settings ("Show first: Term / Definition / Default").
const { test, expect } = require('./support/fixtures');

const front = (page) => page.locator('.card-front .card-content');
const frontLabel = (page) => page.locator('.card-front .card-label');
const back = (page) => page.locator('.card-back .card-content');

const OSMOSIS = { term: 'Osmosis', definition: 'Water moving across a membrane' };
const LATENCY = { term: 'Latency', definition: 'Delay before a response' };

async function openStudy(page) {
  await page.goto('/study');
}
async function studyDeck(page, title) {
  await page.locator('.set-card', { hasText: title }).click();
  await expect(page).toHaveURL(/\/study\/session$/);
}

test.describe('logged in', () => {
  test.beforeEach(async ({ login }) => { await login(); });

  test('a deck set to Definition shows the definition first; a deck without a setting follows the global default', async ({ page, mockApi }) => {
    mockApi.flashcards.addSet({ title: 'Biology', studySettings: { prompt_side: 'definition' }, cards: [OSMOSIS] });
    mockApi.flashcards.addSet({ title: 'Networks', cards: [LATENCY] });

    await openStudy(page);
    await studyDeck(page, 'Biology');
    await expect(front(page)).toHaveText(OSMOSIS.definition);
    await expect(frontLabel(page)).toHaveText('Definition');
    await expect(back(page)).toHaveText(OSMOSIS.term);

    await openStudy(page);
    await studyDeck(page, 'Networks');
    await expect(front(page)).toHaveText(LATENCY.term); // global default: term first
    await expect(frontLabel(page)).toHaveText('Front');
  });

  test('the global "Start with side" is the default; a deck set to Term overrides it', async ({ page, mockApi }) => {
    mockApi.flashcards.addSet({ title: 'Networks', cards: [LATENCY] });
    mockApi.flashcards.addSet({ title: 'Biology', studySettings: { prompt_side: 'term' }, cards: [OSMOSIS] });
    await page.addInitScript(() => localStorage.setItem('study-settings', JSON.stringify({ startWith: 'back' })));

    await openStudy(page);
    await studyDeck(page, 'Networks');
    await expect(front(page)).toHaveText(LATENCY.definition);

    await openStudy(page);
    await studyDeck(page, 'Biology');
    await expect(front(page)).toHaveText(OSMOSIS.term);
  });

  test('ANKI All (mixed decks) shows each card per its own deck', async ({ page, mockApi }) => {
    mockApi.flashcards.addSet({ title: 'Biology', studySettings: { prompt_side: 'definition' }, cards: [{ ...OSMOSIS, due: true }] });
    mockApi.flashcards.addSet({ title: 'Networks', cards: [{ ...LATENCY, due: true }] });

    await openStudy(page);
    await page.getByRole('button', { name: /ANKI All/ }).click();
    await expect(page).toHaveURL(/\/study\/session$/);

    const seen = [];
    for (let i = 0; i < 2; i++) {
      await expect(front(page)).not.toHaveText('');
      seen.push(await front(page).textContent());
      await page.keyboard.press('Space');
      await page.keyboard.press('3'); // Good
    }
    expect(seen.sort()).toEqual([LATENCY.term, OSMOSIS.definition].sort());
  });

  test('the deck editor saves "Show first", and Default clears it', async ({ page, mockApi }) => {
    const set = mockApi.flashcards.addSet({ title: 'Networks', cards: [LATENCY] });
    const choose = async (label) => {
      await page.getByTestId('set-prompt-side').locator('.dropdown-button').click();
      await page.getByTestId('set-prompt-side').locator('.dropdown-item', { hasText: label }).click();
    };
    const lastPut = () => mockApi.calls(`/flashcards/sets/${set.set_id}`, 'PUT').at(-1)?.body;

    await page.goto(`/study/set/${set.set_id}`);
    await page.getByText('Options', { exact: true }).click();
    await expect(page.getByTestId('set-prompt-side')).toContainText('Default (Study settings)');
    await choose('Definition');
    await page.locator('.save-btn').click();
    await expect.poll(() => lastPut()?.study_settings).toEqual({ prompt_side: 'definition' });
    expect(mockApi.flashcards.set(set.set_id).study_settings).toEqual({ prompt_side: 'definition' });

    await page.goto(`/study/set/${set.set_id}`);
    await page.getByText('Options', { exact: true }).click();
    await expect(page.getByTestId('set-prompt-side')).toContainText('Definition');
    await choose('Default (Study settings)');
    await page.locator('.save-btn').click();
    await expect.poll(() => lastPut()?.study_settings).toEqual({ prompt_side: null });
    expect(mockApi.flashcards.set(set.set_id).study_settings).toEqual({});
  });
});

test('logged out: the setting is kept with the locally saved deck', async ({ page }) => {
  await page.goto('/study/set/new');
  await page.locator('.text-input').first().fill('Offline deck');
  await page.getByText('Options', { exact: true }).click();
  await page.getByTestId('set-prompt-side').locator('.dropdown-button').click();
  await page.getByTestId('set-prompt-side').locator('.dropdown-item', { hasText: 'Definition' }).click();
  await page.locator('.save-btn').click();
  await expect(page).toHaveURL(/\/study$/);

  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('study-data')).sets.find((s) => s.title === 'Offline deck'));
  expect(stored.studySettings).toEqual({ promptSide: 'definition' });

  await page.reload(); // reopen from localStorage, through the deck's ⋯ → Edit
  const tile = page.locator('.set-card', { hasText: 'Offline deck' });
  await tile.locator('.context-default-trigger').click();
  await tile.locator('.context-item', { hasText: 'Edit' }).click();
  await expect(page).toHaveURL(new RegExp(`/study/set/${stored.id}$`));
  await page.getByText('Options', { exact: true }).click();
  await expect(page.getByTestId('set-prompt-side')).toContainText('Definition');
});
