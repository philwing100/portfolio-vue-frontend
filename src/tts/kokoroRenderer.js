// T-018: Kokoro-82M text-to-speech in the browser (kokoro-js, Apache-2.0).
// kokoro-js's browser build (it bundles transformers.js; onnxruntime-web's .wasm comes from the
// same CDN) is imported from jsdelivr at runtime, only when "Prepare car audio" runs. It is not an
// npm dependency: the npm package pulls in Node-only onnxruntime-node and sharp (~208 MB), whose
// install script fails on Vercel (CUDA binary download 404), and none of that runs in the browser. The model (~310 MB fp32) is
// downloaded from Hugging Face on first use and cached by the browser.
//
// Test seam: if window.__carAudioRenderer is set ({ device, render(text, voice) }), it is used
// instead and nothing is downloaded (e2e tests).

export const MODEL_ID = 'onnx-community/Kokoro-82M-v1.0-ONNX';
export const KOKORO_URL = 'https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/dist/kokoro.web.js';
export const DEFAULT_VOICE = 'af_heart';

// English Kokoro voices offered in the UI (a subset of the 54; af_heart is the best rated).
export const VOICES = [
  { id: 'af_heart', label: 'Heart (US, female)' },
  { id: 'af_bella', label: 'Bella (US, female)' },
  { id: 'af_nicole', label: 'Nicole (US, female)' },
  { id: 'af_sarah', label: 'Sarah (US, female)' },
  { id: 'am_michael', label: 'Michael (US, male)' },
  { id: 'am_fenrir', label: 'Fenrir (US, male)' },
  { id: 'am_puck', label: 'Puck (US, male)' },
  { id: 'bf_emma', label: 'Emma (UK, female)' },
  { id: 'bf_isabella', label: 'Isabella (UK, female)' },
  { id: 'bm_george', label: 'George (UK, male)' },
  { id: 'bm_fable', label: 'Fable (UK, male)' },
];

/** 'webgpu' when the browser exposes a usable WebGPU adapter, else 'wasm'. */
export async function detectDevice() {
  try {
    if (typeof navigator !== 'undefined' && navigator.gpu) {
      const adapter = await navigator.gpu.requestAdapter();
      if (adapter) return 'webgpu';
    }
  } catch { /* no WebGPU */ }
  return 'wasm';
}

let cached = null; // { device, promise }

/**
 * Load the renderer (once per page). onProgress gets transformers.js download events
 * ({ status, file, loaded, total, progress }).
 * @returns {Promise<{ device: 'webgpu'|'wasm'|string, render(text, voice): Promise<{ samples: Float32Array, sampleRate: number }> }>}
 */
export async function loadRenderer({ onProgress, device } = {}) {
  if (typeof window !== 'undefined' && window.__carAudioRenderer) return window.__carAudioRenderer;
  const want = device || await detectDevice();
  if (cached && cached.device === want) return cached.promise;

  const load = async (dev) => {
    const { KokoroTTS } = await import(/* webpackIgnore: true */ KOKORO_URL);
    const tts = await KokoroTTS.from_pretrained(MODEL_ID, { dtype: 'fp32', device: dev, progress_callback: onProgress });
    return {
      device: dev,
      async render(text, voice = DEFAULT_VOICE) {
        const audio = await tts.generate(text, { voice });
        return { samples: audio.audio, sampleRate: audio.sampling_rate };
      },
    };
  };

  const promise = load(want).catch((err) => {
    if (want !== 'webgpu') throw err;
    console.warn('Kokoro on WebGPU failed, falling back to WASM:', err);
    cached = { device: 'wasm', promise: load('wasm') };
    return cached.promise;
  });
  cached = { device: want, promise };
  promise.catch(() => { cached = null; });
  return promise;
}
