// T-018: which card clips need rendering, and how long that will take.
// Pure functions (only textCleanup.js) so they are unit-tested in Node (e2e/car-audio-unit.spec.js).
import { cleanForSpeech, MAX_SPEECH_CHARS } from './textCleanup.js';

export const SIDES = ['term', 'definition'];

/**
 * Compare a deck's cards with its stored clips (GET /card-audio/sets/:id) and list the work.
 * A clip is up to date when it exists and was rendered from the card's current content_hash
 * (SHA-256 of term|definition) for this voice (the status is per voice already).
 *
 * @param {Array<{card_id, term, definition, content_hash, clips: Object}>} cards
 * @returns {{ jobs: Array<{ cardId, side, text, chars, contentHash, reason: 'missing'|'outdated' }>,
 *            skipped: Array<{ cardId, side, reason: 'too_long'|'empty', chars, preview }>,
 *            upToDate: number, total: number, chars: number }}
 */
export function planClips(cards, { maxChars = MAX_SPEECH_CHARS } = {}) {
  const jobs = [];
  const skipped = [];
  let upToDate = 0;
  for (const card of cards || []) {
    for (const side of SIDES) {
      const clip = card.clips && card.clips[side];
      if (clip && clip.content_hash === card.content_hash) { upToDate += 1; continue; }
      const raw = side === 'term' ? card.term : card.definition;
      const clean = cleanForSpeech(raw, { maxChars });
      if (clean.empty || clean.tooLong) {
        skipped.push({
          cardId: card.card_id, side, reason: clean.empty ? 'empty' : 'too_long', chars: clean.chars,
          preview: String(raw ?? '').slice(0, 60),
        });
        continue;
      }
      jobs.push({
        cardId: card.card_id, side, text: clean.text, chars: clean.chars, contentHash: card.content_hash,
        reason: clip ? 'outdated' : 'missing',
      });
    }
  }
  return {
    jobs, skipped, upToDate,
    total: (cards || []).length * SIDES.length,
    chars: jobs.reduce((s, j) => s + j.chars, 0),
  };
}

// Measured in T-015 (FINDINGS.md section 4): render time / audio time, Kokoro fp32.
export const REAL_TIME_FACTOR = { webgpu: 0.14, wasm: 1.9 };
// af_heart at speed 1 speaks about 15 characters a second (15.3 measured on the shared phrases,
// scripts/render-car-audio.mjs, silence trimmed; untrimmed card clips run a little longer).
export const CHARS_PER_SECOND = 15;
// Encode + upload + per-clip overhead, seconds.
export const PER_CLIP_OVERHEAD_S = 0.25;

/** Seconds of speech for a text length. */
export const speechSeconds = (chars) => chars / CHARS_PER_SECOND;

/**
 * Expected render time in seconds.
 * Before any clip is done it uses the T-015 real-time factors for the device; once clips are done
 * it extrapolates from what was measured on this device (msPerChar), which is the honest number.
 */
export function estimateSeconds({ chars, clips, device = 'wasm', measured = null }) {
  if (!chars) return 0;
  if (measured && measured.chars > 0 && measured.ms > 0) {
    return (measured.ms / measured.chars) * chars / 1000;
  }
  const rtf = REAL_TIME_FACTOR[device] ?? REAL_TIME_FACTOR.wasm;
  return speechSeconds(chars) * rtf + clips * PER_CLIP_OVERHEAD_S;
}

/** "about 40 s", "about 3 min", "about 1 h 20 min". */
export function formatDuration(seconds) {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `about ${Math.max(1, s)} s`;
  const m = Math.round(s / 60);
  if (m < 60) return `about ${m} min`;
  return `about ${Math.floor(m / 60)} h ${m % 60} min`;
}

/** "830 KB", "12.4 MB". */
export function formatBytes(bytes) {
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
