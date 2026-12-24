// T-018: render the shared car-study clips into public/car-audio/ (committed; served statically).
//
//   node scripts/render-car-audio.mjs [--out public/car-audio] [--voice af_heart] [--cache-dir <dir>] [--max 500]
//   node scripts/render-car-audio.mjs --only fx    re-make only the chime and bed (no model; keeps the speech)
// A full run replaces phrases/, numbers/ and fx/ and takes ~8 min on an 8-core CPU.
//
// Produces (all mono MP3, 24 kHz):
//   phrases/<key>.mp3      spoken phrases for car study (T-020): "It was", "Studied", ...
//   numbers/<n>.mp3        0..500 spelled out ("one hundred twenty-three")
//   fx/chime-5s.mp3        calm 5 s warning: three soft marimba-like notes G4, C5, E5 (synthesized here)
//   fx/bed-55.mp3          30 s seamless brown-noise loop at -55 dBFS RMS (keeps Chrome treating the
//                          page as audible, T-015 FINDINGS section 1); loop it with <audio loop>
//   manifest.json          what was rendered: texts, durations, sizes, voice, model
//
// Needs: kokoro-js and ffmpeg on PATH (libmp3lame). kokoro-js is not a dependency of this repo
// (its Node-only packages break the Vercel install): `npm i --no-save kokoro-js@1.2.1` first.
// The Kokoro model (~310 MB fp32) is downloaded on first use into transformers.js's cache
// (node_modules/@huggingface/transformers/.cache). To reuse an existing download, pass
// --cache-dir, e.g. D:\Dev\spikes\T-015-tts\node_modules\@huggingface\transformers\.cache.
// Keep large downloads off C: (set HF_HOME / TEMP to a D: folder if needed).
//
// Speech and sounds follow spikes/T-015/tts-scripts/gen-assets.mjs (Kokoro fp32 on the CPU,
// voice af_heart; chime and bed synthesized, so there is no licence question).
import { mkdirSync, writeFileSync, readFileSync, rmSync, statSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
  if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]);
  return acc;
}, []));
const OUT = resolve(args.out || 'public/car-audio');
const VOICE = args.voice || 'af_heart';
const MAX_NUMBER = Number(args.max || 500);
const SPEECH_BITRATE = '40k';
const FX_BITRATE = '64k';
const MODEL_ID = 'onnx-community/Kokoro-82M-v1.0-ONNX';

export const PHRASES = {
  it_was: 'It was',
  studied: 'Studied',
  still_studying: 'Still studying',
  new: 'New',
  resuming: 'Resuming.',
  interrupted: 'Interrupted.',
  paused: 'Pausing, since there was no answer three times. Press next when you are ready.',
  complete: 'Session complete. Cards studied:',
  ready: 'Ready. Here is the first card.',
};

// ── numbers → words (American style: "one hundred twenty-three") ─────────
const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven',
  'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
export function numberWords(n) {
  if (n < 20) return ONES[n];
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : '');
  if (n < 1000) return `${ONES[Math.floor(n / 100)]} hundred${n % 100 ? ` ${numberWords(n % 100)}` : ''}`;
  throw new Error('numbers above 999 are not needed');
}

// ── audio helpers ────────────────────────────────────────────────────────
const RATE = 24000;
function wav16(samples, rate) {
  const buf = Buffer.alloc(44 + samples.length * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + samples.length * 2, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) {
    buf.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(samples[i] * 32767))), 44 + i * 2);
  }
  return buf;
}
const TMP = join(process.env.TEMP || tmpdir(), `car-audio-${process.pid}`);
function writeMp3(samples, rate, file, bitrate) {
  const w = join(TMP, 'x.wav');
  writeFileSync(w, wav16(samples, rate));
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', w, '-ac', '1', '-c:a', 'libmp3lame', '-b:a', bitrate,
    '-write_xing', '1', '-id3v2_version', '0', file]);
  return statSync(file).size;
}
const rms = (s) => Math.sqrt(s.reduce((a, v) => a + v * v, 0) / s.length);
const dbfs = (x) => +(20 * Math.log10(x)).toFixed(1);

/** Trim leading/trailing near-silence, keeping a short pad so words aren't clipped. */
function trimSilence(samples, rate, threshold = 0.008, padMs = 60) {
  let a = 0;
  let b = samples.length - 1;
  while (a < b && Math.abs(samples[a]) < threshold) a++;
  while (b > a && Math.abs(samples[b]) < threshold) b--;
  const pad = Math.round((rate * padMs) / 1000);
  return samples.slice(Math.max(0, a - pad), Math.min(samples.length, b + pad));
}

// 5-second calm warning: three soft marimba-like notes rising (G4, C5, E5), last one rings out.
function chime() {
  const n = RATE * 5;
  const s = new Float64Array(n);
  const notes = [[0.0, 392.0], [1.5, 523.25], [3.0, 659.25]];
  for (const [start, f] of notes) {
    const i0 = Math.round(start * RATE);
    for (let i = i0; i < n; i++) {
      const t = (i - i0) / RATE;
      const attack = Math.min(1, t / 0.008);
      const body = Math.exp(-t / 0.9) * Math.sin(2 * Math.PI * f * t);
      const overtone = 0.25 * Math.exp(-t / 0.15) * Math.sin(2 * Math.PI * f * 4 * t);
      s[i] += attack * (body + overtone);
    }
  }
  const fadeStart = n - RATE * 0.5;
  for (let i = fadeStart; i < n; i++) s[i] *= (n - i) / (n - fadeStart);
  let peak = 0;
  for (const v of s) peak = Math.max(peak, Math.abs(v));
  const gain = 0.18 / peak; // about -15 dBFS peak: clearly there, not startling
  return Array.from(s, (v) => v * gain);
}

// Seamless brown-noise loop scaled to an RMS level in dBFS.
function bed(levelDb, seconds = 30) {
  const n = RATE * seconds;
  const fade = RATE; // 1 s crossfade so the loop point is inaudible
  const raw = new Float64Array(n + fade);
  let b = 0;
  for (let i = 0; i < raw.length; i++) {
    b = 0.995 * b + 0.05 * (Math.random() * 2 - 1);
    raw[i] = b;
  }
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) out[i] = raw[i];
  for (let i = 0; i < fade; i++) {
    const w = i / fade;
    out[i] = raw[n + i] * (1 - w) + raw[i] * w;
  }
  const g = Math.pow(10, levelDb / 20) / rms(out);
  return Array.from(out, (v) => v * g);
}

/** RMS level of an encoded file after decoding (ffmpeg astats, printed on stderr), dBFS. */
function measuredRmsDb(file) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-i', file, '-af', 'astats', '-f', 'null', '-'], { encoding: 'utf8' });
  const m = (r.stderr || '').match(/Overall[\s\S]*?RMS level dB:\s*(-?[\d.]+|-inf)/);
  return m ? Number(m[1]) : null;
}

// ── main ─────────────────────────────────────────────────────────────────
async function main() {
  rmSync(TMP, { recursive: true, force: true });
  mkdirSync(TMP, { recursive: true });
  const onlyFx = args.only === 'fx';
  for (const d of onlyFx ? ['fx'] : ['phrases', 'numbers', 'fx']) {
    rmSync(join(OUT, d), { recursive: true, force: true });
    mkdirSync(join(OUT, d), { recursive: true });
  }

  const manifest = {
    generated: new Date().toISOString(),
    generator: 'scripts/render-car-audio.mjs',
    model: `${MODEL_ID} (fp32)`,
    voice: VOICE,
    format: { mime: 'audio/mpeg', speechBitrate: SPEECH_BITRATE, fxBitrate: FX_BITRATE, sampleRate: RATE, channels: 1 },
    phrases: {},
    numbers: { min: 0, max: MAX_NUMBER, path: 'numbers/{n}.mp3', seconds: [] },
    fx: {},
    totalBytes: 0,
  };

  // Sounds first (no model needed).
  const fx = { 'chime-5s': [chime(), 'Calm 5 s warning before a timeout (G4, C5, E5)'],
    'bed-55': [bed(-55), '30 s brown-noise loop at -55 dBFS RMS; play with loop'] };
  for (const [name, [samples, what]] of Object.entries(fx)) {
    const file = join(OUT, 'fx', `${name}.mp3`);
    const bytes = writeMp3(samples, RATE, file, FX_BITRATE);
    manifest.fx[name] = { file: `fx/${name}.mp3`, what, seconds: samples.length / RATE, bytes,
      rmsDbfs: dbfs(rms(samples)), rmsDbfsAfterMp3: measuredRmsDb(file) };
  }
  console.table(manifest.fx);
  if (onlyFx) { // keep the speech; update the sounds in the existing manifest
    const old = JSON.parse(readFileSync(join(OUT, 'manifest.json'), 'utf8'));
    old.fx = manifest.fx;
    old.sizes.fx = readdirSync(join(OUT, 'fx')).reduce((s, f) => s + statSync(join(OUT, 'fx', f)).size, 0);
    old.totalBytes = old.sizes.phrases + old.sizes.numbers + old.sizes.fx;
    writeFileSync(join(OUT, 'manifest.json'), `${JSON.stringify(old, null, 2)}\n`);
    rmSync(TMP, { recursive: true, force: true });
    return;
  }

  const { KokoroTTS } = await import('kokoro-js');
  if (args['cache-dir']) {
    const { env } = await import('@huggingface/transformers');
    env.cacheDir = resolve(args['cache-dir']);
  }
  const t0 = Date.now();
  const tts = await KokoroTTS.from_pretrained(MODEL_ID, { dtype: 'fp32', device: 'cpu' });
  console.log(`model loaded in ${((Date.now() - t0) / 1000).toFixed(1)} s`);

  let renderMs = 0;
  let speechSec = 0;
  const phraseStats = { chars: 0, seconds: 0 };
  async function say(text, file) {
    const t = Date.now();
    const audio = await tts.generate(text, { voice: VOICE });
    renderMs += Date.now() - t;
    const raw = audio.audio;
    const trimmed = trimSilence(raw, audio.sampling_rate);
    speechSec += raw.length / audio.sampling_rate;
    const bytes = writeMp3(trimmed, audio.sampling_rate, file, SPEECH_BITRATE);
    return { seconds: +(trimmed.length / audio.sampling_rate).toFixed(2), rawSeconds: raw.length / audio.sampling_rate, bytes };
  }

  for (const [key, text] of Object.entries(PHRASES)) {
    const r = await say(text, join(OUT, 'phrases', `${key}.mp3`));
    manifest.phrases[key] = { file: `phrases/${key}.mp3`, text, seconds: r.seconds, bytes: r.bytes };
    phraseStats.chars += text.length;
    phraseStats.seconds += r.seconds;
  }
  for (let n = 0; n <= MAX_NUMBER; n++) {
    const r = await say(numberWords(n), join(OUT, 'numbers', `${n}.mp3`));
    manifest.numbers.seconds.push(r.seconds);
    if (n % 50 === 0) console.log(`numbers: ${n}/${MAX_NUMBER}`);
  }

  const sizeOf = (dir) => readdirSync(join(OUT, dir)).reduce((s, f) => s + statSync(join(OUT, dir, f)).size, 0);
  manifest.sizes = { phrases: sizeOf('phrases'), numbers: sizeOf('numbers'), fx: sizeOf('fx') };
  manifest.totalBytes = manifest.sizes.phrases + manifest.sizes.numbers + manifest.sizes.fx;
  manifest.render = {
    seconds: +(renderMs / 1000).toFixed(1), speechSeconds: +speechSec.toFixed(1),
    realTimeFactor: +(renderMs / 1000 / speechSec).toFixed(2),
    phraseCharsPerSecond: +(phraseStats.chars / phraseStats.seconds).toFixed(1),
  };
  writeFileSync(join(OUT, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  rmSync(TMP, { recursive: true, force: true });
  console.log('render:', manifest.render, 'sizes:', manifest.sizes, 'total bytes:', manifest.totalBytes);
}

main().catch((err) => { console.error(err); process.exit(1); });
