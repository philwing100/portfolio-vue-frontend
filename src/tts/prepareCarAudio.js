// T-018: "Prepare car audio" for one deck.
// Fetch the deck's clip status, render only missing/outdated clips (both sides of each card),
// encode each to Ogg Opus and upload it as soon as it is done. Cancellable with an AbortSignal;
// a second run finds everything up to date and does nothing.
import { cardAudioApi } from '@/api/cardAudio';
import { planClips, estimateSeconds } from './clipPlan';
import { encodeOggOpus } from './oggOpus';
import { loadRenderer } from './kokoroRenderer';

/**
 * @param {object} o
 * @param {string} o.setId
 * @param {string} o.voice
 * @param {(e: object) => void} [o.onProgress]  phases: 'status', 'loading', 'rendering', 'done'
 * @param {AbortSignal} [o.signal]
 * @param {object} [o.api]        defaults to cardAudioApi (seam for tests)
 * @param {Function} [o.getRenderer] defaults to loadRenderer
 * @param {Function} [o.encode]   defaults to encodeOggOpus
 * @returns {Promise<{ rendered, failed, stale, skipped, cancelled, bytes, seconds, device, plan }>}
 */
export async function prepareCarAudio({
  setId, voice, onProgress = () => {}, signal,
  api = cardAudioApi, getRenderer = loadRenderer, encode = encodeOggOpus,
}) {
  const t0 = Date.now();
  const status = await api.getDeckStatus(setId, voice);
  const plan = planClips(status.cards);
  const result = {
    rendered: 0, failed: [], stale: 0, skipped: plan.skipped, cancelled: false, bytes: 0,
    seconds: 0, device: null, plan, status,
  };
  onProgress({ phase: 'status', plan, status });
  if (!plan.jobs.length) {
    onProgress({ phase: 'done', result });
    return result;
  }

  onProgress({ phase: 'loading' });
  const renderer = await getRenderer({ onProgress: (e) => onProgress({ phase: 'loading', download: e }) });
  result.device = renderer.device;

  const measured = { ms: 0, chars: 0 };
  let charsLeft = plan.chars;
  const report = (done, current) => onProgress({
    phase: 'rendering', done, total: plan.jobs.length, current, device: renderer.device,
    etaSeconds: estimateSeconds({ chars: charsLeft, clips: plan.jobs.length - done, device: renderer.device, measured: measured.chars ? measured : null }),
    bytes: result.bytes,
  });
  report(0, plan.jobs[0]);

  for (let i = 0; i < plan.jobs.length; i++) {
    if (signal && signal.aborted) { result.cancelled = true; break; }
    const job = plan.jobs[i];
    const started = performance.now();
    try {
      // eslint-disable-next-line no-await-in-loop
      const { samples, sampleRate } = await renderer.render(job.text, voice);
      // eslint-disable-next-line no-await-in-loop
      const blob = await encode(samples, sampleRate);
      if (signal && signal.aborted) { result.cancelled = true; break; }
      // eslint-disable-next-line no-await-in-loop
      await api.uploadClip({ cardId: job.cardId, side: job.side, voice, contentHash: job.contentHash, blob, signal });
      result.rendered += 1;
      result.bytes += blob.size;
    } catch (err) {
      if (signal && signal.aborted) { result.cancelled = true; break; }
      const code = err && err.response && err.response.status;
      if (code === 409) result.stale += 1; // card edited while rendering: next run picks it up
      else if (!err.response && err.request) throw err; // network down: stop the run
      else result.failed.push({ ...job, error: String((err && err.message) || err) });
    }
    measured.ms += performance.now() - started;
    measured.chars += job.chars;
    charsLeft -= job.chars;
    report(i + 1, plan.jobs[i + 1]);
  }

  result.seconds = (Date.now() - t0) / 1000;
  onProgress({ phase: 'done', result });
  return result;
}
