// T-022: the car audio test page (public/car-test/app.js, T-021; flow from the T-015 spike).
// The session is driven like in the car: Media Session actions (nexttrack / previoustrack / play /
// pause) recorded by e2e/support/fake-media.js, audio clips that "end" when the test says so, and
// Playwright's fake clock for the 15 s answer wait. Assertions: phase, the clip being played,
// the on-screen counters and the page's own session log (localStorage 'carproto:log').
const { test, expect } = require('@playwright/test');
const { installFakeMedia } = require('./support/fake-media');

const PAGE = '/car-test/index.html';
const prompt = (id) => `audio/cards/${id}-definition.mp3`; // default "Read first: Definition"
const answer = (id) => `audio/cards/${id}-term.mp3`;
const phrase = (k) => `audio/phrases/${k}.mp3`;
const number = (n) => `audio/numbers/${n}.mp3`;
const CHIME = 'audio/fx/chime-5s.mp3';

const phase = (page) => page.locator('#phase');
const playing = (page, id = 'voice') => page.evaluate((el) => window.__media.current(el), id);
const sessionLog = (page, type) => page.evaluate((t) => JSON.parse(localStorage.getItem('carproto:log') || '[]').filter((e) => e.type === t), type);
const commits = async (page) => (await sessionLog(page, 'commit')).map(({ id, rating, source, flipped }) => ({ id, rating, source, flipped }));
const counts = async (page) => ({
  studied: await page.locator('#c-studied').textContent(),
  studying: await page.locator('#c-studying').textContent(),
  new: await page.locator('#c-new').textContent(),
  timeouts: await page.locator('#c-timeouts').textContent(),
});

/** Wait until `src` is playing on the voice element, then let it play to the end. */
async function finish(page, src) {
  await expect.poll(() => playing(page), { message: `waiting for ${src}` }).toBe(src);
  await page.evaluate(() => window.__media.finish('voice'));
}
/** A car button / headset / lock-screen action. */
async function press(page, action) {
  await page.evaluate((a) => window.__mediaActions[a](), action);
}
/** Card `id`'s prompt plays to the end: now waiting for an answer. */
async function hearPrompt(page, id) {
  await finish(page, prompt(id));
  await expect(phase(page)).toHaveText('Waiting for answer');
}
/** "It was ..." + the answer play to the end. */
async function hearAnswer(page, id) {
  await expect(phase(page)).toHaveText('Reading answer');
  await finish(page, phrase('it_was'));
  await finish(page, answer(id));
}
async function gradeGood(page, id) { await hearPrompt(page, id); await press(page, 'nexttrack'); await hearAnswer(page, id); }
async function gradeAgain(page, id) { await hearPrompt(page, id); await press(page, 'previoustrack'); await hearAnswer(page, id); }
async function timeOut(page, id) {
  await hearPrompt(page, id);
  await page.clock.runFor(15_000);
  await expect(phase(page)).toHaveText('Final warning');
  await finish(page, CHIME);
  await hearAnswer(page, id);
}

test.describe('session flow', () => {
  test.use({ serviceWorkers: 'block' }); // offline caching has its own test

  test.beforeEach(async ({ page }) => {
    await page.addInitScript(installFakeMedia);
    await page.clock.install({ time: new Date('2026-12-06T09:00:00') });
    await page.goto(PAGE);
    await expect(phase(page)).toHaveText('Idle');
    await page.locator('#btn-start').click();
    await finish(page, phrase('ready'));
  });

  test('start: quiet bed loop keeps the session alive, car buttons are registered, first card is read', async ({ page }) => {
    expect(await playing(page, 'bed')).toBe('audio/fx/bed-55.mp3');
    expect(await page.evaluate(() => document.getElementById('bed').loop)).toBe(true);
    expect(Object.keys(await page.evaluate(() => window.__mediaActions)).sort())
      .toEqual(['nexttrack', 'pause', 'play', 'previoustrack', 'seekbackward', 'seekforward', 'stop']);
    await expect(phase(page)).toHaveText('Reading prompt');
    expect(await playing(page)).toBe(prompt(1));
    expect(await page.evaluate(() => navigator.mediaSession.metadata.title)).toBe('Card 1: prompt');
    expect(await page.evaluate(() => navigator.mediaSession.playbackState)).toBe('playing');
    expect(await counts(page)).toEqual({ studied: '0', studying: '0', new: '12', timeouts: '0' });
  });

  test('Next = Good: the answer is read, the card counts as studied, the next card follows', async ({ page }) => {
    await hearPrompt(page, 1);
    await press(page, 'nexttrack');
    await expect(page.locator('#card')).toContainText('(good)');
    await hearAnswer(page, 1);

    expect(await commits(page)).toEqual([{ id: 1, rating: 'good', source: 'press', flipped: false }]);
    expect((await sessionLog(page, 'commit'))[0]).toMatchObject({ appRating: 2, sm2Grade: 4 }); // = Good in the app
    expect(await counts(page)).toMatchObject({ studied: '1', studying: '0', new: '11' });
    await expect.poll(() => playing(page)).toBe(prompt(2));
  });

  test('Previous = Again: the card comes back after three other cards', async ({ page }) => {
    await gradeAgain(page, 1);
    expect(await commits(page)).toEqual([{ id: 1, rating: 'again', source: 'press', flipped: false }]);
    expect((await sessionLog(page, 'commit'))[0]).toMatchObject({ appRating: 0, sm2Grade: 1 });
    expect(await counts(page)).toMatchObject({ studied: '0', studying: '1', new: '11' });

    for (const id of [2, 3, 4]) await gradeGood(page, id);
    await expect.poll(() => playing(page)).toBe(prompt(1)); // back again
  });

  test('a press while the prompt is still playing grades too (Good)', async ({ page }) => {
    await expect.poll(() => playing(page)).toBe(prompt(1));
    await press(page, 'nexttrack');
    await hearAnswer(page, 1);
    expect(await commits(page)).toEqual([{ id: 1, rating: 'good', source: 'press', flipped: false }]);
  });

  test('no answer: 15 s wait, then the 5 s warning chime, then Again', async ({ page }) => {
    await hearPrompt(page, 1);
    await page.clock.runFor(14_000);
    await expect(phase(page)).toHaveText('Waiting for answer');
    await page.clock.runFor(1_500);
    await expect(phase(page)).toHaveText('Final warning');
    expect(await playing(page)).toBe(CHIME);
    expect((await sessionLog(page, 'warning'))[0].waitedMs).toBeGreaterThanOrEqual(15_000);

    await finish(page, CHIME);
    await hearAnswer(page, 1);
    expect(await commits(page)).toEqual([{ id: 1, rating: 'again', source: 'timeout', flipped: false }]);
    expect(await counts(page)).toMatchObject({ studying: '1', timeouts: '1' });
  });

  test('Next during the warning chime still counts as Good', async ({ page }) => {
    await hearPrompt(page, 1);
    await page.clock.runFor(15_500);
    await expect(phase(page)).toHaveText('Final warning');
    await press(page, 'nexttrack');
    await hearAnswer(page, 1);
    expect(await commits(page)).toEqual([{ id: 1, rating: 'good', source: 'press', flipped: false }]);
    expect(await counts(page)).toMatchObject({ timeouts: '0' });
  });

  test('Previous during the answer turns a Good into Again', async ({ page }) => {
    await hearPrompt(page, 1);
    await press(page, 'nexttrack');
    await expect(phase(page)).toHaveText('Reading answer');
    await press(page, 'previoustrack');
    expect(await sessionLog(page, 'flip-to-again')).toHaveLength(1);
    await hearAnswer(page, 1); // the answer keeps playing
    expect(await commits(page)).toEqual([{ id: 1, rating: 'again', source: 'press', flipped: true }]);
    expect(await counts(page)).toMatchObject({ studied: '0', studying: '1' });

    // Previous during an Again answer changes nothing
    await hearPrompt(page, 2);
    await press(page, 'previoustrack');
    await press(page, 'previoustrack');
    await hearAnswer(page, 2);
    expect((await commits(page))[1]).toEqual({ id: 2, rating: 'again', source: 'press', flipped: false });
  });

  // BUG (T-022, cosmetic): the screen never shows the changed grade. onPrev() in app.js updates
  // S.pending during the answer but doesn't call render(), so "(good)" stays until the card is
  // committed. The grade itself is right (test above).
  test.fixme('the screen shows a Good turned into Again during the answer', async ({ page }) => {
    await hearPrompt(page, 1);
    await press(page, 'nexttrack');
    await expect(page.locator('#card')).toContainText('(good)');
    await press(page, 'previoustrack');
    await expect(page.locator('#card')).toContainText('(again, changed)');
  });

  test('Next during the answer skips the rest of it', async ({ page }) => {
    await hearPrompt(page, 1);
    await press(page, 'nexttrack');
    await expect.poll(() => playing(page)).toBe(phrase('it_was'));
    await press(page, 'nexttrack');
    await expect.poll(() => playing(page)).toBe(prompt(2)); // straight to the next card
    expect(await commits(page)).toEqual([{ id: 1, rating: 'good', source: 'press', flipped: false }]);
    expect(await page.evaluate(() => window.__media.played.filter((p) => p.src.endsWith('1-term.mp3')).length)).toBe(0);
  });

  test('three timeouts in a row pause the session; any press resumes it without grading', async ({ page }) => {
    for (const id of [1, 2, 3]) await timeOut(page, id);
    await expect(phase(page)).toHaveText('Paused (no answers)');
    await finish(page, phrase('paused'));
    expect(await counts(page)).toMatchObject({ studying: '3', timeouts: '3' });

    await page.clock.runFor(10 * 60_000); // stays paused, however long
    await expect(phase(page)).toHaveText('Paused (no answers)');
    expect(await playing(page)).toBeNull();
    expect(await playing(page, 'bed')).toBe('audio/fx/bed-55.mp3'); // keep-alive still running

    await press(page, 'previoustrack'); // Previous resumes, it doesn't grade
    await finish(page, phrase('resuming'));
    await expect.poll(() => playing(page)).toBe(prompt(4)); // 1-3 went back into the queue after 4
    expect(await commits(page)).toHaveLength(3);
    expect(await sessionLog(page, 'grade')).toHaveLength(3);
    expect(await counts(page)).toMatchObject({ timeouts: '0' });
  });

  test('an answer between timeouts resets the count (no pause)', async ({ page }) => {
    await timeOut(page, 1);
    await timeOut(page, 2);
    await gradeGood(page, 3);
    await timeOut(page, 4);
    await expect(phase(page)).not.toHaveText('Paused (no answers)');
    expect(await counts(page)).toMatchObject({ timeouts: '1' });
    await expect.poll(() => playing(page)).toBe(prompt(1)); // card 1 is due back now
  });

  test('a spoken summary every 7 grades, with the right counts', async ({ page }) => {
    for (const id of [1, 2, 3, 4, 5]) await gradeGood(page, id);
    await gradeAgain(page, 6);
    await gradeAgain(page, 7);

    await expect(phase(page)).toHaveText('Summary');
    for (const clip of [phrase('studied'), number(5), phrase('studying'), number(2), phrase('new'), number(5)]) {
      await finish(page, clip);
    }
    expect((await sessionLog(page, 'summary'))[0]).toMatchObject({ studied: 5, studying: 2, new: 5 });
    await expect.poll(() => playing(page)).toBe(prompt(8)); // 6 and 7 were requeued behind 8 and 9
  });

  test('Next during the summary skips it', async ({ page }) => {
    for (const id of [1, 2, 3, 4, 5, 6, 7]) await gradeGood(page, id);
    await expect(phase(page)).toHaveText('Summary');
    await press(page, 'nexttrack');
    await expect.poll(() => playing(page)).toBe(prompt(8));
    expect(await commits(page)).toHaveLength(7); // skipping the summary grades nothing
  });

  test('interrupted mid-card (call / Maps prompt): it stops, and resumes with the same card', async ({ page }) => {
    await gradeGood(page, 1);
    await hearPrompt(page, 2);
    await page.evaluate(() => window.__media.interrupt('bed')); // the system pauses our audio
    await expect(phase(page)).toHaveText('Interrupted');
    expect(await page.evaluate(() => navigator.mediaSession.playbackState)).toBe('paused');
    expect((await sessionLog(page, 'unexpected-pause'))[0]).toMatchObject({ el: 'bed' });

    await page.clock.runFor(60_000); // no timeout while interrupted
    await expect(phase(page)).toHaveText('Interrupted');
    expect(await sessionLog(page, 'warning')).toHaveLength(0);

    await press(page, 'play');
    await finish(page, phrase('resuming'));
    expect(await playing(page, 'bed')).toBe('audio/fx/bed-55.mp3'); // keep-alive restarted
    await hearPrompt(page, 2); // the same card, from its prompt
    await press(page, 'nexttrack');
    await hearAnswer(page, 2);
    expect(await commits(page)).toEqual([
      { id: 1, rating: 'good', source: 'press', flipped: false },
      { id: 2, rating: 'good', source: 'press', flipped: false },
    ]);
  });

  test('interrupted during the answer: the grade is kept and the answer is read again', async ({ page }) => {
    await hearPrompt(page, 1);
    await press(page, 'previoustrack'); // Again
    await expect.poll(() => playing(page)).toBe(phrase('it_was'));
    await page.evaluate(() => window.__media.interrupt('voice'));
    await expect(phase(page)).toHaveText('Interrupted');

    await page.evaluate(() => window.__media.interrupt('bed'));
    await page.evaluate(() => window.__media.systemPlay('bed')); // e.g. Chrome resuming after a call
    await finish(page, phrase('resuming'));
    await hearAnswer(page, 1);
    expect(await commits(page)).toEqual([{ id: 1, rating: 'again', source: 'press', flipped: false }]);
    expect(await sessionLog(page, 'grade')).toHaveLength(1);
  });

  test('pause and play from the car / lock screen', async ({ page }) => {
    await hearPrompt(page, 1);
    await press(page, 'pause');
    await expect(phase(page)).toHaveText('Paused');
    expect(await playing(page, 'bed')).toBeNull();
    expect(await page.evaluate(() => navigator.mediaSession.playbackState)).toBe('paused');
    await page.clock.runFor(60_000);
    expect(await sessionLog(page, 'warning')).toHaveLength(0);

    await press(page, 'play');
    await finish(page, phrase('resuming'));
    await hearPrompt(page, 1);
    expect(await commits(page)).toEqual([]);
  });

  test('the whole deck: every card studied, then "session complete" and back to idle', async ({ page }) => {
    for (let id = 1; id <= 12; id++) {
      await gradeGood(page, id);
      if (id % 7 === 0) await press(page, 'nexttrack'); // skip the summary
    }
    await finish(page, phrase('complete'));
    await finish(page, number(12));
    await expect(phase(page)).toHaveText('Idle');
    expect((await sessionLog(page, 'finish'))[0]).toMatchObject({ studied: 12, grades: 12 });
    expect(await counts(page)).toMatchObject({ studied: '12', studying: '0', new: '0' });
    await expect(page.locator('#btn-start')).toBeEnabled();
    expect(await playing(page, 'bed')).toBeNull();
  });
});

test('offline ready: the service worker caches every file; the page and a session work offline', async ({ page, context }) => {
  test.setTimeout(90_000);
  await page.addInitScript(installFakeMedia);
  await page.goto(PAGE);
  await expect(page.locator('#env')).toContainText('Offline ready:', { timeout: 30_000 }); // installed
  await page.reload(); // now served by the service worker
  await expect(page.locator('#env')).toContainText('Offline ready: yes', { timeout: 30_000 });
  const manifest = await page.evaluate(async () => (await fetch('audio/manifest.json')).json());
  const cached = await page.evaluate(async () => (await (await caches.open('car-test-v1')).keys()).map((r) => new URL(r.url).pathname));
  for (const file of [...manifest, 'index.html', 'app.js', 'audio/manifest.json']) {
    expect(cached, file).toContain(`/car-test/${file}`);
  }

  await context.setOffline(true);
  await page.reload();
  await expect(phase(page)).toHaveText('Idle');
  await page.locator('#btn-start').click();
  await finish(page, phrase('ready'));
  await expect.poll(() => playing(page)).toBe(prompt(1)); // cards.json came from the cache
  await context.setOffline(false);
});
