// T-018: car audio settings (localStorage 'car-audio-settings'). The voice clips are rendered with.
import { DEFAULT_VOICE, VOICES } from './kokoroRenderer';

const LS_KEY = 'car-audio-settings';

export function loadCarAudioSettings() {
  try {
    const parsed = JSON.parse(localStorage.getItem(LS_KEY) || '{}') || {};
    const voice = VOICES.some(v => v.id === parsed.voice) ? parsed.voice : DEFAULT_VOICE;
    return { voice };
  } catch {
    return { voice: DEFAULT_VOICE };
  }
}

export function saveCarAudioSettings(settings) {
  const merged = { ...loadCarAudioSettings(), ...(settings || {}) };
  try { localStorage.setItem(LS_KEY, JSON.stringify(merged)); } catch { /* ignore */ }
  return merged;
}
