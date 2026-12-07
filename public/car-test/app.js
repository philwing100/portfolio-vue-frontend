// Car audio test page (Settings → Testing, T-021): the T-015 in-car flashcard study prototype +
// diagnostics, for the T-016 test run. Standalone: it uses its own sample cards and doesn't call the API.
//
// Implements the decided flow (see the T-015 ticket):
//   prompt -> wait (15 s) -> calm 5 s warning -> timeout = Again
//   Next = Good, Previous = Again; then the answer is read ("It was ...")
//   Previous during the answer turns a Good into Again; Next during the answer skips it
//   3 timeouts in a row -> pause; any press resumes
//   spoken summary every 7 grades; "cards studied" at the end
//   interruptions (call, Maps prompt, Bluetooth drop) -> resume with the interrupted card
// and logs everything needed to judge whether a web page survives screen off / power button /
// other apps / calls on the phone.
'use strict';

const $ = (id) => document.getElementById(id);
const V = $('voice');   // speech + chime clips (and the whole timeline in strategy B)
const BED = $('bed');   // quiet keep-alive loop (strategy A) / empty WAV (strategy C)
const SAMPLE = $('sample');

const GOOD = 'good';
const AGAIN = 'again';
const SUMMARY_EVERY = 7;
const MAX_TIMEOUTS = 3;
const WARNING_SEC = 5;
const LEGACY_SILENT_WAV = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';
const VOICES = ['af_heart', 'af_bella', 'am_michael', 'bf_emma', 'am_fenrir', 'bf_isabella'];
const ACTIVE_PHASES = ['prompt', 'wait', 'warning', 'answer', 'summary', 'paused', 'announce'];

// ── log ─────────────────────────────────────────────────────────────────
const LOG_KEY = 'carproto:log';
const LOG_MAX = 4000;
let logEntries = [];
try { logEntries = JSON.parse(localStorage.getItem(LOG_KEY) || '[]'); } catch { logEntries = []; }
let logDirty = false;
function log(type, data = {}) {
  const e = { ...data, t: new Date().toISOString(), type, vis: document.visibilityState, phase: S.phase };
  logEntries.push(e);
  if (logEntries.length > LOG_MAX) logEntries.splice(0, logEntries.length - LOG_MAX);
  logDirty = true;
  queueMicrotask(flushLog);
  renderLog();
}
function flushLog() {
  if (!logDirty) return;
  logDirty = false;
  try { localStorage.setItem(LOG_KEY, JSON.stringify(logEntries)); } catch { /* full */ }
}
const fmt = (e) => {
  const { t, type, vis, phase, ...rest } = e;
  const extra = Object.keys(rest).length ? ' ' + JSON.stringify(rest) : '';
  return `${t.slice(11, 19)} [${vis[0]}] ${phase || '-'} ${type}${extra}`;
};
let showFullLog = false;
function renderLog() {
  const list = showFullLog ? logEntries : logEntries.slice(-25);
  $('log').textContent = list.map(fmt).reverse().join('\n');
}

// ── session state ───────────────────────────────────────────────────────
const S = {
  phase: 'idle',
  settings: null,
  cards: [],
  status: {},          // card id -> 'new' | 'studying' | 'studied'
  queue: [],           // card ids still to present
  current: null,       // card being presented (not committed yet)
  pending: null,       // { rating, source, flipped } for the current card
  timeoutsInARow: 0,
  grades: 0,
  interruptedFrom: null,
  gen: 0,              // bumps whenever the flow moves on; stale async steps check it
  waitDeadline: 0,
  timeline: null,      // strategy B: { url, promptEnd, waitEnd }
  wakeLock: null,
  retryTimer: null,
};

// ── audio helpers ───────────────────────────────────────────────────────
// Every play()/pause()/src change we make is "expected"; any other pause is an interruption.
function expect(el, kind) { el[`_expect_${kind}`] = (el[`_expect_${kind}`] || 0) + 1; }
function consume(el, kind) {
  if (el[`_expect_${kind}`] > 0) { el[`_expect_${kind}`]--; return true; }
  return false;
}
function stopEl(el) {
  if (!el.paused) expect(el, 'pause');
  el.pause();
}
async function startEl(el) {
  expect(el, 'play');
  try {
    await el.play();
    return true;
  } catch (err) {
    consume(el, 'play');
    log('play-failed', { el: el.id, error: String(err && err.name || err) });
    return false;
  }
}

/** Play one clip on the voice element; resolves when it ends (false if cancelled/failed). */
function playClip(src, g) {
  return new Promise((resolve) => {
    if (g !== S.gen) return resolve(false);
    stopEl(V);
    V.loop = false;
    V.src = src;
    const done = (ok) => { V.onended = null; V.onerror = null; V._cancel = null; resolve(ok); };
    V.onended = () => done(g === S.gen);
    V.onerror = () => { log('media-error', { el: 'voice', src, code: V.error && V.error.code }); done(false); };
    V._cancel = () => done(false);
    startEl(V).then((ok) => { if (!ok) done(false); });
  });
}
async function playSeq(srcs, g) {
  for (const src of srcs) {
    if (!(await playClip(src, g))) return false;
  }
  return true;
}
function cancelVoice() {
  if (V._cancel) V._cancel();
  stopEl(V);
  if (window.speechSynthesis) speechSynthesis.cancel();
}

/** Browser speech (strategy C only). */
function speak(text, g) {
  return new Promise((resolve) => {
    if (g !== S.gen || !window.speechSynthesis) return resolve(false);
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.onend = () => resolve(g === S.gen);
    u.onerror = (e) => { log('speech-error', { error: e.error }); resolve(false); };
    speechSynthesis.speak(u);
  });
}

const clip = {
  side: (card, side) => `audio/cards/${card.id}-${side}.mp3`,
  phrase: (k) => `audio/phrases/${k}.mp3`,
  number: (n) => `audio/numbers/${Math.min(n, 40)}.mp3`,
  chime: 'audio/fx/chime-5s.mp3',
  bed: (lvl) => `audio/fx/bed${lvl === 'silent' ? '-silent' : lvl}.mp3`,
};

// ── strategy B: build one WAV per card = prompt + quiet bed + chime (bed under the chime too) ──
const decodeCache = new Map();
async function decode(src) {
  if (!decodeCache.has(src)) {
    decodeCache.set(src, (async () => {
      const buf = await (await fetch(src)).arrayBuffer();
      const ctx = new OfflineAudioContext(1, 1, 24000);
      return ctx.decodeAudioData(buf);
    })());
  }
  return decodeCache.get(src);
}
function encodeWav(samples, rate) {
  const b = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const w = (o, s) => [...s].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); b.setUint32(4, 36 + samples.length * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true); b.setUint32(24, rate, true);
  b.setUint32(28, rate * 2, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true); w(36, 'data');
  b.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) b.setInt16(44 + i * 2, Math.max(-1, Math.min(1, samples[i])) * 32767, true);
  return new Blob([b], { type: 'audio/wav' });
}
async function buildTimeline(card) {
  const rate = 24000;
  const [prompt, bed, chime] = await Promise.all([
    decode(clip.side(card, S.settings.promptSide)), decode(clip.bed(S.settings.bed)), decode(clip.chime),
  ]);
  const p = prompt.getChannelData(0), bd = bed.getChannelData(0), ch = chime.getChannelData(0);
  const waitN = Math.round(S.settings.waitSec * rate);
  const total = p.length + waitN + ch.length;
  const out = new Float32Array(total);
  out.set(p, 0);
  for (let i = p.length; i < total; i++) out[i] = bd[(i - p.length) % bd.length];
  for (let i = 0; i < ch.length; i++) out[p.length + waitN + i] += ch[i];
  if (S.timeline && S.timeline.url) URL.revokeObjectURL(S.timeline.url);
  return { url: URL.createObjectURL(encodeWav(out, rate)), promptEnd: p.length / rate, waitEnd: (p.length + waitN) / rate };
}

// ── keep-alive element ──────────────────────────────────────────────────
async function ensureKeepAlive() {
  const st = S.settings.strategy;
  if (st === 'timeline') return; // the timeline itself is the media
  if (!BED.paused) return;
  if (st === 'bed') { BED.src = BED.src.endsWith(clip.bed(S.settings.bed)) ? BED.src : clip.bed(S.settings.bed); BED.volume = 1; }
  if (st === 'legacy') { BED.src = LEGACY_SILENT_WAV; BED.volume = 0; }
  BED.loop = true;
  await startEl(BED);
}

// ── flow ────────────────────────────────────────────────────────────────
function setPhase(p) {
  S.phase = p;
  render();
  updateMediaSession();
}

async function presentCard() {
  const g = ++S.gen;
  const card = S.current;
  log('card', { id: card.id, term: card.term });
  S.pending = null;
  setPhase('prompt');
  const side = S.settings.promptSide;
  const st = S.settings.strategy;

  if (st === 'timeline') {
    S.timeline = await buildTimeline(card);
    if (g !== S.gen) return;
    V.ontimeupdate = () => {
      if (g !== S.gen) return;
      if (S.phase === 'prompt' && V.currentTime >= S.timeline.promptEnd) { setPhase('wait'); S.waitStarted = performance.now(); }
      if (S.phase === 'wait' && V.currentTime >= S.timeline.waitEnd) {
        log('warning', { waitedMs: Math.round(performance.now() - S.waitStarted) });
        setPhase('warning');
      }
    };
    const ended = await playClip(S.timeline.url, g);
    V.ontimeupdate = null;
    if (ended && g === S.gen) grade(AGAIN, 'timeout');
    return;
  }

  const ok = st === 'legacy' ? await speak(card[side], g) : await playClip(clip.side(card, side), g);
  if (!ok || g !== S.gen) return;
  setPhase('wait');
  S.waitStarted = performance.now();
  S.waitDeadline = Date.now() + S.settings.waitSec * 1000;
  waitTick(g);
}

// The wait is checked by a timer AND by the bed element's timeupdate events, so a throttled timer
// alone can't stretch it (the log records how long it really took).
function waitTick(g) {
  if (g !== S.gen || S.phase !== 'wait') return;
  if (Date.now() >= S.waitDeadline) {
    log('warning', { waitedMs: Math.round(performance.now() - S.waitStarted) });
    playWarning(g);
    return;
  }
  clearTimeout(S.waitTimer);
  S.waitTimer = setTimeout(() => waitTick(g), 250);
}
BED.addEventListener('timeupdate', () => waitTick(S.gen));

async function playWarning(g) {
  setPhase('warning');
  const ended = await playClip(clip.chime, g);
  if (ended && g === S.gen) grade(AGAIN, 'timeout');
}

function grade(rating, source) {
  if (!['prompt', 'wait', 'warning'].includes(S.phase)) return;
  S.pending = { rating, source, flipped: false };
  S.timeoutsInARow = source === 'timeout' ? S.timeoutsInARow + 1 : 0;
  log('grade', { id: S.current.id, rating, source });
  readAnswer();
}

async function readAnswer() {
  const g = ++S.gen;
  clearTimeout(S.waitTimer);
  cancelVoice();
  setPhase('answer');
  const card = S.current;
  const answerSide = S.settings.promptSide === 'definition' ? 'term' : 'definition';
  const ok = S.settings.strategy === 'legacy'
    ? await speak(`It was ${card[answerSide]}`, g)
    : await playSeq([clip.phrase('it_was'), clip.side(card, answerSide)], g);
  if (ok && g === S.gen) commit();
}

function commit() {
  const card = S.current;
  const { rating, source, flipped } = S.pending;
  S.status[card.id] = rating === GOOD ? 'studied' : 'studying';
  if (rating === AGAIN) S.queue.splice(Math.min(3, S.queue.length), 0, card.id); // comes back soon
  S.grades++;
  log('commit', { id: card.id, rating, source, flipped, appRating: rating === GOOD ? 2 : 0, sm2Grade: rating === GOOD ? 4 : 1 });
  S.current = null;
  S.pending = null;
  render();
  if (S.timeoutsInARow >= MAX_TIMEOUTS) return pauseForTimeouts();
  if (S.grades % SUMMARY_EVERY === 0 && S.queue.length) return summary();
  nextCard();
}

function counts() {
  const v = Object.values(S.status);
  return {
    studied: v.filter((s) => s === 'studied').length,
    studying: v.filter((s) => s === 'studying').length,
    new: v.filter((s) => s === 'new').length,
  };
}

async function summary() {
  const g = ++S.gen;
  setPhase('summary');
  const c = counts();
  log('summary', c);
  const ok = S.settings.strategy === 'legacy'
    ? await speak(`Studied ${c.studied}. Still studying ${c.studying}. New ${c.new}.`, g)
    : await playSeq([
      clip.phrase('studied'), clip.number(c.studied),
      clip.phrase('studying'), clip.number(c.studying),
      clip.phrase('new'), clip.number(c.new),
    ], g);
  if (ok && g === S.gen) nextCard();
}

function nextCard() {
  if (!S.queue.length) return finish();
  const id = S.queue.shift();
  S.current = S.cards.find((c) => c.id === id);
  presentCard();
}

async function pauseForTimeouts() {
  const g = ++S.gen;
  setPhase('paused');
  log('paused', { reason: 'timeouts' });
  if (S.settings.strategy === 'legacy') await speak('Pausing. Press next when you are ready.', g);
  else await playClip(clip.phrase('paused'), g);
  if (g !== S.gen) return;
  if (S.settings.strategy === 'timeline') { // keep something audible playing while paused
    V.src = clip.bed(S.settings.bed);
    V.loop = true;
    startEl(V);
  }
}

async function resume(reason) {
  const from = S.phase === 'interrupted' ? S.interruptedFrom : S.phase;
  log('resume', { reason, from });
  stopRetry();
  S.timeoutsInARow = 0;
  const g = ++S.gen;
  cancelVoice();
  setPhase('announce');
  await ensureKeepAlive();
  if (S.settings.strategy === 'legacy') await speak('Resuming.', g);
  else await playClip(clip.phrase('resuming'), g);
  if (g !== S.gen) return;
  if (S.current && S.pending) readAnswer();    // was hearing the answer: hear it again, keep the grade
  else if (S.current) presentCard();           // the interrupted card, from its prompt
  else nextCard();                             // was between cards
}

async function finish() {
  const g = ++S.gen;
  setPhase('announce');
  const studied = counts().studied;
  log('finish', { studied, grades: S.grades });
  if (S.settings.strategy === 'legacy') await speak(`Session complete. Cards studied: ${studied}.`, g);
  else await playSeq([clip.phrase('complete'), clip.number(studied)], g);
  stopSession('finished');
}

// ── interruptions ───────────────────────────────────────────────────────
function onElementPause(e) {
  const el = e.target;
  if (consume(el, 'pause') || el.ended) return;
  if (el === V && V.paused && !V.src) return;
  log('unexpected-pause', { el: el.id, at: +el.currentTime.toFixed(2) });
  if (!ACTIVE_PHASES.includes(S.phase)) return;
  S.interruptedFrom = S.phase;
  ++S.gen;                     // abandon whatever was in progress
  clearTimeout(S.waitTimer);
  if (V._cancel) V._cancel();
  if (window.speechSynthesis) speechSynthesis.cancel();
  stopEl(V);
  if (S.current && ['prompt', 'wait', 'warning'].includes(S.interruptedFrom)) S.pending = null;
  setPhase('interrupted');
  if (S.settings.retryPlay) startRetry();
}
function onElementPlay(e) {
  const el = e.target;
  if (consume(el, 'play')) return;
  log('unexpected-play', { el: el.id }); // e.g. Chrome resuming the session after a call
  if (S.phase === 'interrupted') resume('system-resumed-' + el.id);
}
for (const el of [V, BED]) {
  el.addEventListener('pause', onElementPause);
  el.addEventListener('play', onElementPlay);
  for (const type of ['stalled', 'waiting', 'error', 'emptied', 'suspend']) {
    el.addEventListener(type, () => { if (type !== 'suspend' && type !== 'emptied') log(`media-${type}`, { el: el.id }); });
  }
}
function startRetry() {
  stopRetry();
  S.retryTimer = setInterval(async () => {
    if (S.phase !== 'interrupted') return stopRetry();
    const el = S.settings.strategy === 'timeline' ? V : BED;
    if (S.settings.strategy === 'timeline') { V.src = clip.bed(S.settings.bed); V.loop = true; }
    const ok = await startEl(el);
    log('retry-play', { ok });
    if (ok && S.phase === 'interrupted') resume('retry');
  }, 5000);
}
function stopRetry() { clearInterval(S.retryTimer); S.retryTimer = null; }

// ── buttons (car + screen) ──────────────────────────────────────────────
function onNext(source) {
  log('press', { button: 'next', source });
  switch (S.phase) {
    case 'prompt': case 'wait': case 'warning': return grade(GOOD, 'press');
    case 'answer': return commit();
    case 'summary': ++S.gen; return nextCard();
    case 'paused': case 'interrupted': case 'user-paused': return resume('next');
    default: return undefined;
  }
}
function onPrev(source) {
  log('press', { button: 'previous', source });
  switch (S.phase) {
    case 'prompt': case 'wait': case 'warning': return grade(AGAIN, 'press');
    case 'answer':
      if (S.pending && S.pending.rating === GOOD) {
        S.pending.rating = AGAIN;
        S.pending.flipped = true;
        S.timeoutsInARow = 0;
        log('flip-to-again', { id: S.current.id });
      }
      return undefined;
    case 'paused': case 'interrupted': case 'user-paused': return resume('previous');
    default: return undefined;
  }
}
function onUserPause() {
  if (!ACTIVE_PHASES.includes(S.phase) && S.phase !== 'interrupted') return;
  log('user-pause');
  S.interruptedFrom = S.phase;
  ++S.gen;
  clearTimeout(S.waitTimer);
  cancelVoice();
  stopEl(BED);
  if (S.current && ['prompt', 'wait', 'warning'].includes(S.interruptedFrom)) S.pending = null;
  setPhase('user-paused');
}

function setupMediaSession() {
  if (!('mediaSession' in navigator)) return;
  const handlers = {
    nexttrack: () => onNext('media'),
    previoustrack: () => onPrev('media'),
    play: () => { if (['user-paused', 'interrupted', 'paused'].includes(S.phase)) resume('media-play'); },
    pause: () => onUserPause(),
    stop: () => onUserPause(),
    seekforward: () => onNext('media-seekforward'),
    seekbackward: () => onPrev('media-seekbackward'),
  };
  for (const [action, fn] of Object.entries(handlers)) {
    try {
      navigator.mediaSession.setActionHandler(action, () => { log('media-action', { action }); fn(); });
    } catch (err) {
      log('media-action-unsupported', { action });
    }
  }
}
function updateMediaSession() {
  if (!('mediaSession' in navigator) || !window.MediaMetadata) return;
  const label = S.current ? `Card ${S.current.id}: ${S.phase}` : S.phase;
  navigator.mediaSession.metadata = new MediaMetadata({ title: label, artist: 'Flashcards (car prototype)', album: 'T-015' });
  navigator.mediaSession.playbackState = ['idle', 'user-paused', 'interrupted'].includes(S.phase) ? 'paused' : 'playing';
}

// ── start / stop ────────────────────────────────────────────────────────
async function startSession() {
  S.settings = {
    strategy: $('set-strategy').value,
    bed: $('set-bed').value,
    promptSide: $('set-side').value,
    waitSec: Math.max(3, Number($('set-wait').value) || 15),
    wakeLock: $('set-wakelock').checked,
    retryPlay: $('set-retry').checked,
  };
  S.cards = await (await fetch('audio/cards.json')).json();
  S.status = Object.fromEntries(S.cards.map((c) => [c.id, 'new']));
  S.queue = S.cards.map((c) => c.id);
  S.current = null; S.pending = null; S.grades = 0; S.timeoutsInARow = 0;
  log('session-start', { settings: S.settings });
  $('btn-start').disabled = true;
  $('btn-stop').disabled = false;
  setupMediaSession();
  if (S.settings.wakeLock) requestWakeLock();
  await ensureKeepAlive();
  const g = ++S.gen;
  setPhase('announce');
  if (S.settings.strategy === 'legacy') await speak('Ready. Here is the first card.', g);
  else await playClip(clip.phrase('ready'), g);
  if (g === S.gen) nextCard();
}
function stopSession(reason) {
  ++S.gen;
  clearTimeout(S.waitTimer);
  stopRetry();
  cancelVoice();
  stopEl(BED);
  log('session-stop', { reason });
  S.current = null;
  setPhase('idle');
  $('btn-start').disabled = false;
  $('btn-stop').disabled = true;
  if (S.wakeLock) { S.wakeLock.release().catch(() => {}); S.wakeLock = null; }
}

async function requestWakeLock() {
  if (!('wakeLock' in navigator)) return log('wakelock-unavailable');
  try {
    S.wakeLock = await navigator.wakeLock.request('screen');
    log('wakelock-on');
    S.wakeLock.addEventListener('release', () => log('wakelock-released'));
  } catch (err) { log('wakelock-failed', { error: String(err) }); }
}

// ── page lifecycle + timer health ───────────────────────────────────────
document.addEventListener('visibilitychange', () => {
  log('visibility', { state: document.visibilityState });
  if (document.visibilityState === 'visible' && S.settings && S.settings.wakeLock && S.phase !== 'idle') requestWakeLock();
});
document.addEventListener('freeze', () => { log('page-freeze'); flushLog(); });
document.addEventListener('resume', () => log('page-resume'));
window.addEventListener('pagehide', () => { log('pagehide'); flushLog(); });
window.addEventListener('online', () => log('online'));
window.addEventListener('offline', () => log('offline'));

let lastTick = Date.now();
let maxLate = 0;
setInterval(() => {
  const now = Date.now();
  const late = now - lastTick - 1000;
  lastTick = now;
  maxLate = Math.max(maxLate, late);
  if (late > 1500) log('timer-late', { lateMs: late });
}, 1000);
setInterval(() => {
  if (S.phase === 'idle') return;
  log('heartbeat', { maxTimerLateMs: maxLate, bedPaused: BED.paused, voicePaused: V.paused });
  maxLate = 0;
}, 60000);

// ── UI ──────────────────────────────────────────────────────────────────
function render() {
  const names = {
    idle: 'Idle', prompt: 'Reading prompt', wait: 'Waiting for answer', warning: 'Final warning',
    answer: 'Reading answer', summary: 'Summary', paused: 'Paused (no answers)', interrupted: 'Interrupted',
    'user-paused': 'Paused', announce: '…',
  };
  $('phase').textContent = names[S.phase] || S.phase;
  const c = S.current;
  $('card').innerHTML = c
    ? `<div class="side">Definition</div>${c.definition}<div class="side">Term</div>${S.phase === 'answer' ? c.term : '…'}${S.pending ? ` <b>(${S.pending.rating}${S.pending.flipped ? ', changed' : ''})</b>` : ''}`
    : '';
  const n = counts();
  $('c-studied').textContent = n.studied;
  $('c-studying').textContent = n.studying;
  $('c-new').textContent = n.new;
  $('c-timeouts').textContent = S.timeoutsInARow;
}

$('btn-start').onclick = () => startSession();
$('btn-stop').onclick = () => stopSession('button');
$('btn-next').onclick = () => onNext('screen');
$('btn-prev').onclick = () => onPrev('screen');
$('btn-log-full').onclick = () => { showFullLog = !showFullLog; $('btn-log-full').textContent = showFullLog ? 'Show recent' : 'Show full log'; renderLog(); };
$('btn-log-copy').onclick = async () => {
  try { await navigator.clipboard.writeText(logEntries.map(fmt).join('\n')); log('log-copied'); } catch (e) { log('copy-failed', { error: String(e) }); }
};
$('btn-log-download').onclick = () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(logEntries, null, 1)], { type: 'application/json' }));
  a.download = `car-test-log-${new Date().toISOString().slice(0, 16).replace(/:/g, '')}.json`;
  a.click();
};
$('btn-log-mark').onclick = () => {
  const text = prompt('Marker text (e.g. "power button pressed")'); // eslint-disable-line no-alert
  if (text) log('marker', { text });
};
document.querySelectorAll('[data-mark]').forEach((b) => {
  b.onclick = () => { log('marker', { text: b.dataset.mark }); b.textContent = 'Marked ✓'; };
});
$('btn-log-clear').onclick = () => { logEntries = []; logDirty = true; flushLog(); renderLog(); };

for (const v of VOICES) {
  const b = document.createElement('button');
  b.textContent = v;
  b.onclick = () => { SAMPLE.src = `audio/voices/${v}.mp3`; SAMPLE.play(); };
  $('voices').appendChild(b);
}

$('btn-bench').onclick = async () => {
  const out = $('bench-out');
  const dtype = $('bench-dtype').value;
  const device = $('bench-device').value;
  out.textContent = 'Loading model (first time downloads it)…';
  try {
    const { KokoroTTS } = await import('https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/dist/kokoro.web.js');
    const t0 = performance.now();
    const tts = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { dtype, device });
    const loadMs = performance.now() - t0;
    await tts.generate('Warm up.', { voice: 'af_heart' });
    const text = 'An operation that has the same effect whether it is applied once or many times.';
    const t1 = performance.now();
    const a = await tts.generate(text, { voice: 'af_heart' });
    const ms = performance.now() - t1;
    const sec = a.audio.length / a.sampling_rate;
    const rtf = ms / 1000 / sec;
    out.textContent = `${dtype}/${device}: model load ${(loadMs / 1000).toFixed(1)} s; rendered ${sec.toFixed(1)} s of speech in ${(ms / 1000).toFixed(1)} s (real-time factor ${rtf.toFixed(2)}; below 1 = faster than real time).`;
    log('benchmark', { dtype, device, loadMs: Math.round(loadMs), renderMs: Math.round(ms), audioSec: +sec.toFixed(2), rtf: +rtf.toFixed(2) });
  } catch (err) {
    out.textContent = `Failed: ${err && err.message || err}`;
    log('benchmark-failed', { dtype, device, error: String(err && err.message || err) });
  }
};

$('env').innerHTML = [
  `User agent: ${navigator.userAgent}`,
  `Secure context: ${window.isSecureContext}`,
  `Media Session: ${'mediaSession' in navigator}`,
  `Wake Lock: ${'wakeLock' in navigator}`,
  `WebGPU: ${'gpu' in navigator}`,
  `speechSynthesis: ${'speechSynthesis' in window}`,
  `Installed (standalone): ${window.matchMedia('(display-mode: standalone)').matches}`,
].join('<br>');
log('page-load', { secure: window.isSecureContext, ua: navigator.userAgent });

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').then(
    () => log('sw-registered'),
    (err) => log('sw-failed', { error: String(err) }),
  );
  // "Offline ready" = this page is served by the service worker and every audio file is cached,
  // so it keeps working in the car with no signal.
  navigator.serviceWorker.ready.then(async () => {
    const cached = (await (await caches.open('car-test-v1')).keys()).length;
    const controlled = !!navigator.serviceWorker.controller;
    let expected = Infinity;
    try { expected = (await (await fetch('audio/manifest.json')).json()).length + 3; } catch { /* offline, not cached yet */ }
    const ready = controlled && cached >= expected;
    $('env').insertAdjacentHTML('afterbegin', `<b style="color:${ready ? 'var(--good)' : 'var(--again)'}">Offline ready: ${ready ? 'yes' : 'not yet, reload the page once'}</b> (cached files: ${cached})<br>`);
  });
}
render();
renderLog();
