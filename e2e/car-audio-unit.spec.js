// T-018 unit tests (pure functions, run in Node by Playwright; no browser page):
//   src/tts/textCleanup.js (text clean-up), src/tts/clipPlan.js (missing/outdated clip detection,
//   estimates), src/tts/oggOpus.js (Ogg Opus muxer).
const { test, expect } = require('@playwright/test');
const path = require('path');
const { pathToFileURL } = require('url');

const load = (rel) => import(pathToFileURL(path.join(__dirname, '..', 'src', 'tts', rel)).href);

// Pure functions: run once, not per browser project.
test.beforeEach(({}, testInfo) => { // eslint-disable-line no-empty-pattern
  test.skip(testInfo.project.name !== 'desktop', 'node-only unit tests run in one project');
});

test.describe('cleanForSpeech', () => {
  const cases = [
    ['**Mitochondria** — the *power*house', 'Mitochondria, the powerhouse'],
    ['<p>H<sub>2</sub>O &amp; CO<sub>2</sub></p><br>Line two', 'H2O and CO2. Line two'],
    ['- first\n- second', 'first. second'],
    ['# Heading\nBody text', 'Heading. Body text'],
    ['C# and C++ are 50% faster -> better', 'C sharp and C plus plus are 50 percent faster to better'],
    ['See [the docs](https://example.com) 🎉', 'See the docs'],
    ['Visit https://example.com/x now', 'Visit link now'],
    ['~3 km/h at 20°C', 'about 3 km slash h at 20 degrees Celsius'],
    ['#3: 2 + 2 = 4, 1/2', 'number 3: 2 plus 2 equals 4, 1 over 2'],
    ['x ≤ y, a ≠ b, 3 × 4', 'x is at most y, a is not equal to b, 3 times 4'],
    ['`code` and ```js\nlet a\n```', 'code and let a'],
    ['  lots   of\t\tspace  ', 'lots of space'],
    ['snake_case', 'snake case'],
    ['“Quoted” — ‘single’', '"Quoted", \'single\''],
  ];
  for (const [input, expected] of cases) {
    test(`cleans ${JSON.stringify(input).slice(0, 40)}`, async () => {
      const { cleanForSpeech } = await load('textCleanup.js');
      const r = cleanForSpeech(input);
      expect(r.text).toBe(expected);
      expect(r.empty).toBe(false);
      expect(r.tooLong).toBe(false);
    });
  }

  test('empty, symbol-only and over-long text', async () => {
    const { cleanForSpeech, MAX_SPEECH_CHARS } = await load('textCleanup.js');
    expect(cleanForSpeech('   ')).toMatchObject({ text: '', empty: true });
    expect(cleanForSpeech(null)).toMatchObject({ text: '', empty: true });
    expect(cleanForSpeech('*** --- ***')).toMatchObject({ empty: true });
    expect(cleanForSpeech('🎉')).toMatchObject({ empty: true });
    expect(MAX_SPEECH_CHARS).toBe(500);
    expect(cleanForSpeech('a'.repeat(500)).tooLong).toBe(false);
    expect(cleanForSpeech('a'.repeat(501))).toMatchObject({ tooLong: true, chars: 501 });
    expect(cleanForSpeech('a'.repeat(50), { maxChars: 20 }).tooLong).toBe(true);
  });
});

test.describe('planClips', () => {
  const H1 = 'a'.repeat(64);
  const H2 = 'b'.repeat(64);
  const clip = (hash) => ({ content_hash: hash, mime: 'audio/ogg', bytes: 1000 });

  test('lists missing and outdated sides, skips up-to-date ones', async () => {
    const { planClips } = await load('clipPlan.js');
    const plan = planClips([
      { card_id: 'c1', term: 'One', definition: 'First card.', content_hash: H1, clips: {} },
      { card_id: 'c2', term: 'Two', definition: 'Second card.', content_hash: H1, clips: { term: clip(H1), definition: clip(H1) } },
      { card_id: 'c3', term: 'Three', definition: 'Edited card.', content_hash: H2, clips: { term: clip(H1), definition: clip(H2) } },
    ]);
    expect(plan.total).toBe(6);
    expect(plan.upToDate).toBe(3);
    expect(plan.jobs.map((j) => [j.cardId, j.side, j.reason])).toEqual([
      ['c1', 'term', 'missing'], ['c1', 'definition', 'missing'], ['c3', 'term', 'outdated'],
    ]);
    expect(plan.jobs[2]).toMatchObject({ text: 'Three', contentHash: H2, chars: 5 });
    expect(plan.chars).toBe('One'.length + 'First card.'.length + 'Three'.length);
    expect(plan.skipped).toEqual([]);
  });

  test('a second run after every upload has nothing to do', async () => {
    const { planClips } = await load('clipPlan.js');
    const cards = [{ card_id: 'c1', term: 'One', definition: 'Uno', content_hash: H1, clips: {} }];
    expect(planClips(cards).jobs).toHaveLength(2);
    cards[0].clips = { term: clip(H1), definition: clip(H1) };
    const plan = planClips(cards);
    expect(plan.jobs).toEqual([]);
    expect(plan.upToDate).toBe(2);
  });

  test('cleans the text it plans and skips empty or too-long sides', async () => {
    const { planClips } = await load('clipPlan.js');
    const plan = planClips([
      { card_id: 'c1', term: '**Bold**', definition: '   ', content_hash: H1, clips: {} },
      { card_id: 'c2', term: 'Essay', definition: 'word '.repeat(200), content_hash: H1, clips: {} },
    ]);
    expect(plan.jobs.map((j) => j.text)).toEqual(['Bold', 'Essay']);
    expect(plan.skipped.map((s) => [s.cardId, s.side, s.reason])).toEqual([['c1', 'definition', 'empty'], ['c2', 'definition', 'too_long']]);
    expect(planClips([]).total).toBe(0);
    expect(planClips(undefined).jobs).toEqual([]);
  });
});

test.describe('estimates', () => {
  test('device factors before rendering, measured speed after', async () => {
    const { estimateSeconds, CHARS_PER_SECOND, REAL_TIME_FACTOR, PER_CLIP_OVERHEAD_S, formatDuration, formatBytes } = await load('clipPlan.js');
    const chars = CHARS_PER_SECOND * 100; // 100 s of speech
    const gpu = estimateSeconds({ chars, clips: 10, device: 'webgpu' });
    const cpu = estimateSeconds({ chars, clips: 10, device: 'wasm' });
    expect(gpu).toBeCloseTo(100 * REAL_TIME_FACTOR.webgpu + 10 * PER_CLIP_OVERHEAD_S, 5);
    expect(cpu).toBeGreaterThan(100); // slower than real time on the CPU
    expect(estimateSeconds({ chars: 1000, clips: 5, measured: { ms: 2000, chars: 100 } })).toBeCloseTo(20, 5);
    expect(estimateSeconds({ chars: 0, clips: 0 })).toBe(0);
    expect(formatDuration(0.2)).toBe('about 1 s');
    expect(formatDuration(42)).toBe('about 42 s');
    expect(formatDuration(150)).toBe('about 3 min');
    expect(formatDuration(4800)).toBe('about 1 h 20 min');
    expect(formatBytes(2048)).toBe('2 KB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB');
  });
});

test.describe('Ogg Opus muxer', () => {
  // First two pages of a file made by ffmpeg/libopus (reference for the CRC and header layout).
  const REF_HEAD_PAGE = '4f676753000200000000000000006b21bbf200000000ac68940801134f707573486561640101380180bb0000000000';
  const REF_TAGS_PAGE = '4f676753000000000000000000006b21bbf201000000d05e57de013d4f707573546167730c0000004c61766636322e332e313030010000001d000000656e636f6465723d4c61766336322e31312e313030206c69626f707573';

  test('CRC matches pages written by libogg (via ffmpeg)', async () => {
    const { oggCrc } = await load('oggOpus.js');
    for (const hex of [REF_HEAD_PAGE, REF_TAGS_PAGE]) {
      const page = Buffer.from(hex, 'hex');
      const stored = page.readUInt32LE(22);
      page.writeUInt32LE(0, 22);
      expect(oggCrc(page)).toBe(stored);
    }
  });

  test('OpusHead matches the reference layout and pre-skip is read back', async () => {
    const { opusHead, readPreSkip } = await load('oggOpus.js');
    const ref = Buffer.from(REF_HEAD_PAGE, 'hex').subarray(28); // 27-byte header + 1 lacing byte
    const head = opusHead({ preSkip: 312, inputSampleRate: 48000 });
    expect(Buffer.from(head).toString('hex')).toBe(ref.toString('hex'));
    expect(readPreSkip(head)).toBe(312);
    expect(readPreSkip(new Uint8Array(19))).toBe(null);
  });

  test('pages: BOS head, tags, audio pages with granules, EOS trims the end', async () => {
    const { muxOggOpus, oggCrc } = await load('oggOpus.js');
    const packets = Array.from({ length: 120 }, (_, i) => new Uint8Array(i === 5 ? 300 : 80).fill(i));
    const durations = packets.map(() => 960);
    const out = Buffer.from(muxOggOpus(packets, durations, { preSkip: 312, inputSampleRate: 24000, samples48: 115000, serial: 7 }));

    const pages = [];
    for (let off = 0; off < out.length;) {
      expect(out.toString('latin1', off, off + 4)).toBe('OggS');
      const nseg = out[off + 26];
      const lacing = [...out.subarray(off + 27, off + 27 + nseg)];
      const len = 27 + nseg + lacing.reduce((s, v) => s + v, 0);
      const page = Buffer.from(out.subarray(off, off + len));
      const crc = page.readUInt32LE(22);
      page.writeUInt32LE(0, 22);
      expect(oggCrc(page)).toBe(crc);
      pages.push({ flags: page[5], granule: Number(page.readBigInt64LE(6)), serial: page.readUInt32LE(14), seq: page.readUInt32LE(18), lacing, body: page.subarray(27 + nseg) });
      off += len;
    }
    expect(pages[0].flags).toBe(0x02);
    expect(pages[0].body.toString('latin1', 0, 8)).toBe('OpusHead');
    expect(pages[0].body.readUInt32LE(12)).toBe(24000);
    expect(pages[1].body.toString('latin1', 0, 8)).toBe('OpusTags');
    expect(pages.map((p) => p.seq)).toEqual(pages.map((_, i) => i));
    expect(new Set(pages.map((p) => p.serial))).toEqual(new Set([7]));
    const audio = pages.slice(2);
    expect(audio.length).toBe(3); // 50 packets per page
    expect(audio[0].granule).toBe(312 + 50 * 960);
    expect(audio[1].granule).toBe(312 + 100 * 960);
    expect(audio.at(-1).flags).toBe(0x04);
    expect(audio.at(-1).granule).toBe(312 + 115000); // < 312 + 120 * 960: end padding trimmed
    expect(audio[0].lacing.slice(5, 7)).toEqual([255, 45]); // a 300-byte packet takes two segments
    expect(audio.reduce((s, p) => s + p.body.length, 0)).toBe(119 * 80 + 300);
  });
});
