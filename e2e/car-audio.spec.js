// T-018: "Prepare car audio" on a deck (src/components/FlashcardComponents/PrepareCarAudio.vue).
// The Kokoro renderer is replaced by a fake through window.__carAudioRenderer (no model download);
// encoding is the real browser path (WebCodecs Opus + our Ogg muxer). Backend: e2e/support/mock-card-audio.js.
const { test, expect } = require('./support/fixtures');
const { installCardAudioMock } = require('./support/mock-card-audio');

const CARDS = [
  { term: 'Mitochondria', definition: '**Powerhouse** of the cell & makes ATP' },
  { term: 'Idempotent', definition: 'Same effect whether applied once or many times.' },
  { term: 'Osmosis', definition: 'Water moves -> the stronger solution.' },
];

async function fakeRenderer(page, { delayMs = 0 } = {}) {
  await page.addInitScript((delay) => {
    window.__renderCalls = [];
    window.__carAudioRenderer = {
      device: 'webgpu',
      async render(text, voice) {
        window.__renderCalls.push({ text, voice });
        if (delay) await new Promise((r) => setTimeout(r, delay));
        const sr = 24000;
        const n = Math.round(sr * 0.4);
        const samples = new Float32Array(n);
        for (let i = 0; i < n; i++) samples[i] = 0.3 * Math.sin((2 * Math.PI * 220 * i) / sr);
        return { samples, sampleRate: sr };
      },
    };
  }, delayMs);
}

const renderCalls = (page) => page.evaluate(() => window.__renderCalls);

async function openDeck(page, deck) {
  await page.goto(`/study/set/${deck.set_id}`);
  await expect(page.getByTestId('car-audio')).toBeVisible();
}

test.beforeEach(async ({ page, login }) => {
  await page.addInitScript(() => localStorage.setItem('study-anki-info-dismissed', '1'));
  await login();
});

test('prepare renders and uploads every missing clip; a second run does nothing', async ({ page, mockApi }) => {
  const audio = installCardAudioMock(mockApi);
  const deck = audio.addDeck('Biology', CARDS);
  await fakeRenderer(page);
  await openDeck(page, deck);

  await expect(page.getByTestId('car-audio-status')).toContainText('0 of 6 clips ready');
  await expect(page.getByTestId('car-audio-status')).toContainText('6 missing');
  await expect(page.getByTestId('car-audio-estimate')).toContainText('6 clips to render');
  await expect(page.getByTestId('car-audio-estimate')).toContainText('on WebGPU');

  await page.getByTestId('car-audio-prepare').click();
  await expect(page.getByTestId('car-audio-message')).toContainText('Done: 6 clips rendered and uploaded');
  await expect(page.getByTestId('car-audio-status')).toContainText('6 of 6 clips ready');

  // What was spoken: cleaned text, default voice.
  const calls = await renderCalls(page);
  expect(calls).toHaveLength(6);
  expect(calls.every((c) => c.voice === 'af_heart')).toBe(true);
  expect(calls.map((c) => c.text)).toContain('Powerhouse of the cell and makes ATP');
  expect(calls.map((c) => c.text)).toContain('Water moves to the stronger solution.');

  // What was uploaded: Ogg Opus per card side, tagged with the card's hash.
  expect(audio.uploads).toHaveLength(6);
  for (const u of audio.uploads) {
    expect(u.mime).toBe('audio/ogg');
    expect(u.body.toString('latin1', 0, 4)).toBe('OggS');
    expect(u.contentHash).toBe(deck.cards.find((c) => c.card_id === u.cardId).content_hash);
    expect(u.bytes).toBeLessThan(20 * 1024);
  }
  expect(new Set(audio.uploads.map((u) => `${u.cardId}|${u.side}`)).size).toBe(6);

  // The browser can decode what it encoded (0.4 s of audio).
  const seconds = await page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
    const buf = await new OfflineAudioContext(1, 1, 48000).decodeAudioData(bytes.buffer);
    return buf.duration;
  }, audio.uploads[0].body.toString('base64'));
  expect(seconds).toBeGreaterThan(0.35);
  expect(seconds).toBeLessThan(0.5);

  // Second run: nothing missing, nothing rendered or uploaded.
  await page.getByTestId('car-audio-prepare').click();
  await expect(page.getByTestId('car-audio-message')).toContainText('Nothing to do');
  expect(await renderCalls(page)).toHaveLength(6);
  expect(audio.uploads).toHaveLength(6);
});

test('editing a card re-renders only that card; outdated clips are detected', async ({ page, mockApi }) => {
  const audio = installCardAudioMock(mockApi);
  const deck = audio.addDeck('Biology', CARDS);
  await fakeRenderer(page);
  await openDeck(page, deck);
  await page.getByTestId('car-audio-prepare').click();
  await expect(page.getByTestId('car-audio-status')).toContainText('6 of 6 clips ready');

  // Card text changed on the backend (the prune trigger removed its clips).
  audio.editCard(deck.cards[1].card_id, 'Idempotence', 'Same effect once or many times.');
  // Another card changed where the old clips are still stored: shown as outdated.
  audio.editCard(deck.cards[2].card_id, 'Osmosis', 'Water crossing a membrane.', { prune: false });
  await page.reload();
  await expect(page.getByTestId('car-audio-status')).toContainText('2 of 6 clips ready');
  await expect(page.getByTestId('car-audio-status')).toContainText('2 outdated');
  await expect(page.getByTestId('car-audio-status')).toContainText('2 missing');

  await page.getByTestId('car-audio-prepare').click();
  await expect(page.getByTestId('car-audio-message')).toContainText('Done: 4 clips rendered and uploaded');
  const redone = audio.uploads.slice(6);
  expect(redone.map((u) => u.cardId).sort()).toEqual(
    [deck.cards[1].card_id, deck.cards[1].card_id, deck.cards[2].card_id, deck.cards[2].card_id].sort());
  expect((await renderCalls(page)).map((c) => c.text)).toEqual(
    expect.arrayContaining(['Idempotence', 'Same effect once or many times.', 'Water crossing a membrane.']));
  await expect(page.getByTestId('car-audio-status')).toContainText('6 of 6 clips ready');
});

test('prepare shows progress and an estimate, and can be cancelled and resumed', async ({ page, mockApi }) => {
  const audio = installCardAudioMock(mockApi);
  const deck = audio.addDeck('Long deck', Array.from({ length: 6 }, (_, i) => ({ term: `Term ${i}`, definition: `Definition number ${i}.` })));
  await fakeRenderer(page, { delayMs: 250 });
  await openDeck(page, deck);

  await page.getByTestId('car-audio-prepare').click();
  const progress = page.getByTestId('car-audio-progress');
  await expect(progress).toContainText(/\d+ \/ 12 clips · about \d+ (s|min) left · WebGPU/);
  await expect.poll(() => audio.uploads.length).toBeGreaterThanOrEqual(2);
  await page.getByTestId('car-audio-cancel').click();
  await expect(page.getByTestId('car-audio-message')).toContainText('Cancelled after');
  const afterCancel = audio.uploads.length;
  expect(afterCancel).toBeLessThan(12);
  await expect(page.getByTestId('car-audio-status')).toContainText(`${afterCancel} of 12 clips ready`);

  // Resume: renders only what is still missing.
  await page.getByTestId('car-audio-prepare').click();
  await expect(page.getByTestId('car-audio-message')).toContainText(`Done: ${12 - afterCancel} clips`, { timeout: 15_000 });
  expect(audio.uploads).toHaveLength(12);
  expect(new Set(audio.uploads.map((u) => `${u.cardId}|${u.side}`)).size).toBe(12);
});

test('too-long cards are skipped with a warning; the voice setting is used and remembered', async ({ page, mockApi }) => {
  const audio = installCardAudioMock(mockApi);
  const deck = audio.addDeck('Mixed', [
    { term: 'Short', definition: 'Fine.' },
    { term: 'Essay', definition: 'word '.repeat(150) },
  ]);
  await fakeRenderer(page);
  await openDeck(page, deck);

  await expect(page.getByTestId('car-audio-skipped')).toContainText('too long to read aloud');
  await expect(page.getByTestId('car-audio-status')).toContainText('1 skipped');

  await page.getByTestId('car-audio-voice').selectOption('bm_george');
  await expect(page.getByTestId('car-audio-status')).toContainText('0 of 4 clips ready');
  await page.getByTestId('car-audio-prepare').click();
  await expect(page.getByTestId('car-audio-message')).toContainText('Done: 3 clips rendered and uploaded');
  expect(audio.uploads.every((u) => u.voice === 'bm_george')).toBe(true);
  expect((await renderCalls(page)).every((c) => c.voice === 'bm_george')).toBe(true);

  await page.reload();
  await expect(page.getByTestId('car-audio-voice')).toHaveValue('bm_george');
  await expect(page.getByTestId('car-audio-status')).toContainText('3 of 4 clips ready');
  await page.getByTestId('car-audio-prepare').click();
  await expect(page.getByTestId('car-audio-message')).toContainText('Nothing to do');
});

test('car audio is hidden on a new deck that is not saved yet', async ({ page, mockApi }) => {
  const audio = installCardAudioMock(mockApi);
  const deck = audio.addDeck('Biology', CARDS);
  await page.goto('/study/set/new');
  await expect(page.getByText('New Set')).toBeVisible();
  await expect(page.getByTestId('car-audio')).toHaveCount(0);
  expect(audio.statusCalls).toBe(0);
  expect(deck.set_id).toBeTruthy();
});
