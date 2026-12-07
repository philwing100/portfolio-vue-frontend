/**
 * Card audio REST client (T-018). Backend: routes/cardAudio.js, table flashcard_card_audio.
 *
 *   GET    /card-audio/sets/:setId?voice=          deck status: cards + clips + summary + usage
 *   DELETE /card-audio/sets/:setId?voice=          delete a deck's clips
 *   GET    /card-audio/usage                       { clips, bytes } for the user
 *   PUT    /card-audio/cards/:cardId/:side/:voice?content_hash=   upload one clip (audio/ogg|audio/mpeg)
 *   GET    /card-audio/cards/:cardId/:side/:voice[?content_hash=] one clip (owner only)
 */
import { instance as axios } from '@/axios';

const unwrap = r => (r.data && 'data' in r.data ? r.data.data : r.data);
const clipPath = (cardId, side, voice) =>
  `/card-audio/cards/${encodeURIComponent(cardId)}/${side}/${encodeURIComponent(voice)}`;

export const cardAudioApi = {
  getDeckStatus: (setId, voice) =>
    axios.get(`/card-audio/sets/${encodeURIComponent(setId)}`, { params: { voice } }).then(unwrap),

  deleteDeckAudio: (setId, voice = null) =>
    axios.delete(`/card-audio/sets/${encodeURIComponent(setId)}`, { params: voice ? { voice } : {} }).then(unwrap),

  getUsage: () => axios.get('/card-audio/usage').then(unwrap),

  /** Upload one rendered clip. Rejects with status 409 when the card changed meanwhile. */
  uploadClip: ({ cardId, side, voice, contentHash, blob, signal }) =>
    axios.put(clipPath(cardId, side, voice), blob, {
      params: { content_hash: contentHash },
      headers: { 'Content-Type': blob.type || 'audio/ogg' },
      signal,
    }).then(unwrap),

  /** The clip as a Blob (for an object URL). Pass the content hash to use the cacheable URL. */
  fetchClip: (cardId, side, voice, contentHash = null) =>
    axios.get(clipPath(cardId, side, voice), {
      params: contentHash ? { content_hash: contentHash } : {},
      responseType: 'blob',
    }).then(r => r.data),
};
