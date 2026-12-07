// T-022: gaps in the T-018 tests: prepareCarAudio (src/tts/prepareCarAudio.js) error paths, run in
// Node through its seams (api / getRenderer / encode) - no model, no browser. The happy path,
// progress and cancel are covered in the browser by e2e/car-audio.spec.js.
const { test, expect } = require('@playwright/test');
const { loadSrc } = require('./support/node-src');

test.beforeEach(({}, testInfo) => { // eslint-disable-line no-empty-pattern
  test.skip(testInfo.project.name !== 'desktop', 'node-only unit tests run in one project');
});

const H = 'a'.repeat(64);
const card = (id, term, definition, clips = {}) => ({ card_id: id, term, definition, content_hash: H, clips });

/** Fake backend for one deck; `failFor(cardId, side)` decides an upload's error, if any. */
function fakeApi(cards, failFor = () => null) {
  const uploads = [];
  return {
    uploads,
    getDeckStatus: async () => ({ cards }),
    uploadClip: async ({ cardId, side, contentHash, blob }) => {
      const err = failFor(cardId, side);
      if (err) throw err;
      uploads.push({ cardId, side, contentHash, size: blob.size });
      return { card_id: cardId, side };
    },
  };
}
const httpError = (status) => Object.assign(new Error(`HTTP ${status}`), { response: { status }, request: {} });
const networkError = () => Object.assign(new Error('Network Error'), { request: {} });
const renderer = (fail = () => false) => async () => ({
  device: 'wasm',
  render: async (text) => {
    if (fail(text)) throw new Error(`render failed: ${text}`);
    return { samples: new Float32Array(10), sampleRate: 24000 };
  },
});
const encode = async () => ({ size: 100, type: 'audio/ogg' });

test('409 (card edited meanwhile) counts as stale, other errors as failed; the run goes on', async () => {
  const { prepareCarAudio } = await loadSrc('tts/prepareCarAudio.js');
  const api = fakeApi(
    [card('c1', 'One', 'Uno'), card('c2', 'Two', 'Dos'), card('c3', 'Three', 'Tres')],
    (id, side) => (id === 'c1' && side === 'term' ? httpError(409) : id === 'c2' && side === 'definition' ? httpError(500) : null),
  );
  const phases = [];
  const r = await prepareCarAudio({
    setId: 's1', voice: 'af_heart', api, getRenderer: renderer((t) => t === 'Tres'), encode,
    onProgress: (e) => phases.push(e.phase),
  });
  expect(r.rendered).toBe(3); // c1 definition, c2 term, c3 term
  expect(r.stale).toBe(1);
  expect(r.failed.map((f) => [f.cardId, f.side])).toEqual([['c2', 'definition'], ['c3', 'definition']]);
  expect(r.failed[1].error).toContain('render failed');
  expect(r.bytes).toBe(300);
  expect(api.uploads.map((u) => `${u.cardId}/${u.side}`)).toEqual(['c1/definition', 'c2/term', 'c3/term']);
  expect(phases[0]).toBe('status');
  expect(phases.at(-1)).toBe('done');
});

test('a network error stops the run (the next run carries on where it stopped)', async () => {
  const { prepareCarAudio } = await loadSrc('tts/prepareCarAudio.js');
  let calls = 0;
  const api = fakeApi([card('c1', 'One', 'Uno'), card('c2', 'Two', 'Dos')], () => (++calls === 2 ? networkError() : null));
  await expect(prepareCarAudio({ setId: 's1', voice: 'af_heart', api, getRenderer: renderer(), encode })).rejects.toThrow('Network Error');
  expect(api.uploads).toHaveLength(1);
});

test('nothing to do: the renderer is never loaded', async () => {
  const { prepareCarAudio } = await loadSrc('tts/prepareCarAudio.js');
  const current = { content_hash: H, mime: 'audio/ogg', bytes: 10 };
  const api = fakeApi([card('c1', 'One', 'Uno', { term: current, definition: current })]);
  let loaded = false;
  const r = await prepareCarAudio({ setId: 's1', voice: 'af_heart', api, getRenderer: async () => { loaded = true; return renderer()(); }, encode });
  expect(loaded).toBe(false);
  expect(r).toMatchObject({ rendered: 0, stale: 0, failed: [], cancelled: false });
});

test('an aborted signal stops before the next clip', async () => {
  const { prepareCarAudio } = await loadSrc('tts/prepareCarAudio.js');
  const api = fakeApi([card('c1', 'One', 'Uno'), card('c2', 'Two', 'Dos')]);
  const ctrl = new AbortController();
  const r = await prepareCarAudio({
    setId: 's1', voice: 'af_heart', api, getRenderer: renderer(), encode, signal: ctrl.signal,
    onProgress: (e) => { if (e.phase === 'rendering' && e.done === 1) ctrl.abort(); },
  });
  expect(r.cancelled).toBe(true);
  expect(api.uploads).toHaveLength(1);
});
