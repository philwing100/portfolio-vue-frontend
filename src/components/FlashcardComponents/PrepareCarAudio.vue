<template>
  <section v-if="enabled" class="car-audio" data-testid="car-audio">
    <div class="car-audio-head">
      <h2 class="car-audio-title">Car audio</h2>
      <label class="voice-field">
        <span>Voice</span>
        <select v-model="voice" class="voice-select" :disabled="busy" data-testid="car-audio-voice" @change="onVoiceChange">
          <option v-for="v in VOICES" :key="v.id" :value="v.id">{{ v.label }}</option>
        </select>
      </label>
    </div>

    <p class="car-audio-status" data-testid="car-audio-status">
      <template v-if="statusError">{{ statusError }}</template>
      <template v-else-if="!plan">Checking clips…</template>
      <template v-else-if="plan.total === 0">This deck has no saved cards yet.</template>
      <template v-else>
        {{ plan.upToDate }} of {{ plan.total }} clips ready<template v-if="outdatedCount">
        · {{ outdatedCount }} outdated</template><template v-if="missingCount">
        · {{ missingCount }} missing</template><template v-if="plan.skipped.length">
        · {{ plan.skipped.length }} skipped</template>
        <template v-if="usage"> · storage {{ formatBytes(usage.bytes) }} in {{ usage.clips }} clips (all decks)</template>
      </template>
    </p>

    <p v-if="plan && plan.jobs.length && !busy" class="car-audio-estimate" data-testid="car-audio-estimate">
      {{ plan.jobs.length }} clip{{ plan.jobs.length === 1 ? '' : 's' }} to render,
      {{ formatDuration(initialEstimate) }} on {{ deviceLabel(device) }}<template v-if="!modelLoaded">,
      plus loading the voice model (a one-time download of about 310 MB, then a few seconds)</template>.
      <span v-if="device === 'wasm'" class="warn">
        No WebGPU here, so the voice renders on the CPU, slower than real time. A PC with Chrome or Edge is much faster.
      </span>
    </p>

    <ul v-if="plan && plan.skipped.length" class="car-audio-skipped" data-testid="car-audio-skipped">
      <li v-for="s in plan.skipped.slice(0, 5)" :key="s.cardId + s.side">
        Skipped {{ s.side }} of “{{ s.preview }}”: {{ s.reason === 'too_long' ? `too long to read aloud (${s.chars} characters, limit ${maxChars})` : 'nothing to read' }}
      </li>
      <li v-if="plan.skipped.length > 5">… and {{ plan.skipped.length - 5 }} more</li>
    </ul>

    <div v-if="busy" class="car-audio-progress" data-testid="car-audio-progress">
      <div class="bar"><div class="bar-fill" :style="{ width: `${progressPct}%` }" /></div>
      <span v-if="phase === 'loading'">Loading the voice{{ downloadText }}…</span>
      <span v-else-if="phase === 'rendering'">
        {{ progress.done }} / {{ progress.total }} clips · {{ formatDuration(progress.etaSeconds) }} left · {{ deviceLabel(progress.device) }}
      </span>
      <span v-else>Checking clips…</span>
    </div>

    <p v-if="message" class="car-audio-message" :class="{ error: messageIsError }" data-testid="car-audio-message">{{ message }}</p>

    <div class="car-audio-actions">
      <button
        v-if="!busy"
        class="car-btn primary"
        :disabled="!plan || !!statusError"
        data-testid="car-audio-prepare"
        @click="prepare"
      >Prepare car audio</button>
      <button v-else class="car-btn" data-testid="car-audio-cancel" :disabled="cancelling" @click="cancel">
        {{ cancelling ? 'Stopping…' : 'Cancel' }}
      </button>
    </div>
    <p class="car-audio-note">Uses the saved cards. Clips are made in this browser and stored with your account.</p>
  </section>
</template>

<script>
import { cardAudioApi } from '@/api/cardAudio';
import { planClips, estimateSeconds, formatDuration, formatBytes } from '@/tts/clipPlan';
import { MAX_SPEECH_CHARS } from '@/tts/textCleanup';
import { prepareCarAudio } from '@/tts/prepareCarAudio';
import { VOICES, detectDevice } from '@/tts/kokoroRenderer';
import { loadCarAudioSettings, saveCarAudioSettings } from '@/tts/carAudioSettings';

export default {
  name: 'PrepareCarAudio',
  props: {
    setId: { type: [String, Number], required: true },
  },
  data() {
    return {
      VOICES,
      maxChars: MAX_SPEECH_CHARS,
      voice: loadCarAudioSettings().voice,
      plan: null,
      usage: null,
      statusError: '',
      device: null,
      modelLoaded: false,
      busy: false,
      phase: null,
      progress: { done: 0, total: 0, etaSeconds: 0, device: null },
      download: null,
      cancelling: false,
      controller: null,
      message: '',
      messageIsError: false,
    };
  },
  computed: {
    // Backend decks only (UUID ids), signed in. Local demo decks have numeric ids.
    enabled() {
      return !!this.$store.state.isAuthenticated && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(this.setId));
    },
    missingCount() { return this.plan ? this.plan.jobs.filter(j => j.reason === 'missing').length : 0; },
    outdatedCount() { return this.plan ? this.plan.jobs.filter(j => j.reason === 'outdated').length : 0; },
    initialEstimate() {
      return this.plan ? estimateSeconds({ chars: this.plan.chars, clips: this.plan.jobs.length, device: this.device }) : 0;
    },
    progressPct() {
      if (this.phase === 'loading' && this.download && this.download.progress != null) return Math.round(this.download.progress);
      return this.progress.total ? Math.round((this.progress.done / this.progress.total) * 100) : 0;
    },
    downloadText() {
      const d = this.download;
      if (!d || d.status !== 'progress' || !d.total) return '';
      return ` (downloading ${formatBytes(d.loaded)} of ${formatBytes(d.total)})`;
    },
  },
  watch: {
    enabled: {
      immediate: true,
      async handler(on) {
        if (!on) return;
        if (!this.device) this.device = window.__carAudioRenderer ? window.__carAudioRenderer.device : await detectDevice();
        await this.refresh();
      },
    },
  },
  beforeUnmount() {
    if (this.controller) this.controller.abort();
  },
  methods: {
    formatDuration,
    formatBytes,
    deviceLabel(d) {
      if (d === 'webgpu') return 'WebGPU';
      if (d === 'wasm') return 'the CPU (WASM)';
      return d || 'this device';
    },
    async refresh() {
      this.statusError = '';
      try {
        const status = await cardAudioApi.getDeckStatus(this.setId, this.voice);
        this.plan = planClips(status.cards);
        this.usage = status.usage || null;
      } catch (err) {
        this.plan = null;
        this.statusError = err && err.response && err.response.status === 404
          ? 'Car audio needs the deck to be saved to your account first.'
          : 'Could not check the car audio clips (offline?).';
      }
    },
    onVoiceChange() {
      saveCarAudioSettings({ voice: this.voice });
      this.message = '';
      this.refresh();
    },
    cancel() {
      if (!this.controller) return;
      this.cancelling = true;
      this.controller.abort();
    },
    async prepare() {
      this.busy = true;
      this.cancelling = false;
      this.message = '';
      this.messageIsError = false;
      this.phase = 'status';
      this.progress = { done: 0, total: 0, etaSeconds: 0, device: this.device };
      this.download = null;
      this.controller = new AbortController();
      try {
        const result = await prepareCarAudio({
          setId: this.setId,
          voice: this.voice,
          signal: this.controller.signal,
          onProgress: (e) => {
            if (e.phase === 'status') { this.plan = e.plan; this.usage = e.status.usage || this.usage; }
            if (e.phase === 'loading') { this.phase = 'loading'; if (e.download) this.download = e.download; }
            if (e.phase === 'rendering') {
              this.phase = 'rendering';
              this.modelLoaded = true;
              this.progress = { done: e.done, total: e.total, etaSeconds: e.etaSeconds, device: e.device };
            }
          },
        });
        this.message = this.summarize(result);
        this.messageIsError = result.failed.length > 0;
      } catch (err) {
        this.messageIsError = true;
        this.message = `Car audio stopped: ${(err && err.message) || err}`;
      } finally {
        this.busy = false;
        this.phase = null;
        this.controller = null;
        this.cancelling = false;
        await this.refresh();
      }
    },
    summarize(r) {
      if (!r.plan.jobs.length) {
        return r.plan.skipped.length
          ? `Nothing to do: all clips that can be read are ready (${r.plan.skipped.length} skipped).`
          : 'Nothing to do: all clips are ready.';
      }
      const parts = [`${r.cancelled ? 'Cancelled after' : 'Done:'} ${r.rendered} clip${r.rendered === 1 ? '' : 's'} rendered and uploaded (${formatBytes(r.bytes)}, ${formatDuration(r.seconds)})`];
      if (r.stale) parts.push(`${r.stale} changed while rendering (run again)`);
      if (r.failed.length) parts.push(`${r.failed.length} failed: ${r.failed[0].error}`);
      return `${parts.join('; ')}.`;
    },
  },
};
</script>

<style scoped>
.car-audio {
  margin-top: 1.5rem;
  padding: 1rem;
  border: 0.0625rem solid var(--secondaryColor);
  border-radius: 0.5rem;
  color: var(--accentColor);
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}
.car-audio-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  flex-wrap: wrap;
}
.car-audio-title { margin: 0; font-size: 1.05rem; }
.voice-field { display: flex; align-items: center; gap: 0.4rem; font-size: 0.85rem; }
.voice-select {
  background: var(--primaryColor);
  color: var(--accentColor);
  border: 0.0625rem solid var(--secondaryColor);
  border-radius: 0.375rem;
  padding: 0.25rem 0.4rem;
}
.car-audio-status, .car-audio-estimate, .car-audio-message, .car-audio-note { margin: 0; font-size: 0.85rem; }
.car-audio-note { opacity: 0.6; font-size: 0.75rem; }
.car-audio-skipped { margin: 0; padding-left: 1.1rem; font-size: 0.8rem; opacity: 0.85; }
.warn { display: block; color: #fb8c00; margin-top: 0.25rem; }
.car-audio-message.error { color: #e53935; }
.car-audio-progress { display: flex; flex-direction: column; gap: 0.3rem; font-size: 0.85rem; }
.bar { height: 0.4rem; background: var(--secondaryColor); border-radius: 0.2rem; overflow: hidden; }
.bar-fill { height: 100%; background: var(--accentColor); transition: width 0.2s; }
.car-audio-actions { display: flex; gap: 0.5rem; }
.car-btn {
  padding: 0.45rem 0.9rem;
  border-radius: 0.375rem;
  border: 0.0625rem solid var(--accentColor);
  background: transparent;
  color: var(--accentColor);
  cursor: pointer;
  font-weight: 600;
}
.car-btn.primary { background: var(--accentColor); color: var(--primaryColor); }
.car-btn:disabled { opacity: 0.5; cursor: default; }
</style>
