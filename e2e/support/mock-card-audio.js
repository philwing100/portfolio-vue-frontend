// Fake card-audio endpoints (T-018) for UI tests, plus the minimal deck endpoint SetEditor needs.
//   const audio = installCardAudioMock(mockApi);
//   const deck = audio.addDeck('Biology', [{ term, definition }, ...]);
//   await page.goto(`/study/set/${deck.set_id}`);
// Mirrors the backend (routes/cardAudio.js): status per voice, uploads checked against the
// card's content_hash (409 when stale), editing a card prunes its clips, owner = the fake user.
// Inspect audio.uploads ([{ cardId, side, voice, contentHash, mime, bytes, body }]) and audio.clips.
const crypto = require('crypto');

const contentHash = (term, definition) => crypto.createHash('sha256').update(`${term}|${definition}`).digest('hex');

function installCardAudioMock(mockApi) {
  const fake = {
    decks: new Map(),   // set_id -> { set_id, title, cards: [{ card_id, term, definition, content_hash }] }
    clips: new Map(),   // `${card_id}|${side}|${voice}` -> { content_hash, mime, bytes, body }
    uploads: [],
    uploadDelayMs: 0,
    statusCalls: 0,

    addDeck(title, cards) {
      const set_id = crypto.randomUUID();
      const deck = {
        set_id, title,
        cards: cards.map((c) => ({ card_id: crypto.randomUUID(), term: c.term, definition: c.definition, content_hash: contentHash(c.term, c.definition) })),
      };
      this.decks.set(set_id, deck);
      return deck;
    },
    /** Edit a card's text. prune=true mirrors the DB trigger (old clips deleted). */
    editCard(cardId, term, definition, { prune = true } = {}) {
      for (const deck of this.decks.values()) {
        const card = deck.cards.find((c) => c.card_id === cardId);
        if (!card) continue;
        Object.assign(card, { term, definition, content_hash: contentHash(term, definition) });
        if (prune) {
          for (const [k, clip] of this.clips) {
            if (k.startsWith(`${cardId}|`) && clip.content_hash !== card.content_hash) this.clips.delete(k);
          }
        }
        return card;
      }
      throw new Error(`no card ${cardId}`);
    },
    findCard(cardId) {
      for (const deck of this.decks.values()) {
        const card = deck.cards.find((c) => c.card_id === cardId);
        if (card) return card;
      }
      return null;
    },
  };

  const send = (route, status, data) => route.fulfill({
    status, contentType: 'application/json', headers: mockApi.cors(), body: JSON.stringify(data),
  });
  const authed = (req) => {
    const t = req.headers().authorization;
    return !!t && mockApi.validTokens.has(t.replace(/^Bearer\s+/i, ''));
  };

  // GET /flashcards/sets/:id (SetEditor loads the deck from here)
  mockApi.overrides.push({
    match: (m, p) => m === 'GET' && /^\/flashcards\/sets\/[0-9a-f-]{36}$/.test(p) && fake.decks.has(p.split('/')[3]),
    handle: (route) => {
      const deck = fake.decks.get(new URL(route.request().url()).pathname.split('/')[4]);
      return send(route, 200, {
        success: true,
        data: {
          set_id: deck.set_id, title: deck.title, description: null, folder_id: null,
          cards: deck.cards.map((c) => ({ ...c, ease_factor: 2.5, interval_days: 0, repetitions: 0, due_date: null })),
        },
      });
    },
  });

  // /card-audio/**
  mockApi.overrides.push({
    match: (m, p) => p.startsWith('/card-audio/'),
    handle: async (route, body, req) => {
      if (!authed(req)) return send(route, 401, { message: 'Invalid or expired token' });
      const url = new URL(req.url());
      const parts = url.pathname.replace(/^\/api/, '').split('/').filter(Boolean); // card-audio, sets|cards, ...
      const method = req.method();

      if (parts[1] === 'sets' && method === 'GET') {
        fake.statusCalls += 1;
        const deck = fake.decks.get(parts[2]);
        if (!deck) return send(route, 404, { message: 'Set not found' });
        const voice = url.searchParams.get('voice') || 'af_heart';
        let current = 0; let outdated = 0; let bytes = 0;
        const cards = deck.cards.map((c) => {
          const clips = {};
          for (const side of ['term', 'definition']) {
            const clip = fake.clips.get(`${c.card_id}|${side}|${voice}`);
            if (!clip) continue;
            const isCurrent = clip.content_hash === c.content_hash;
            clips[side] = { content_hash: clip.content_hash, mime: clip.mime, bytes: clip.bytes, current: isCurrent };
            if (isCurrent) current += 1; else outdated += 1;
            bytes += clip.bytes;
          }
          return { card_id: c.card_id, term: c.term, definition: c.definition, content_hash: c.content_hash, clips };
        });
        const total = deck.cards.length * 2;
        const all = [...fake.clips.values()];
        return send(route, 200, {
          success: true,
          data: {
            set_id: deck.set_id, voice, cards,
            summary: { cards: deck.cards.length, clips_total: total, clips_current: current, clips_outdated: outdated, clips_missing: total - current - outdated, bytes },
            usage: { clips: all.length, bytes: all.reduce((s, c) => s + c.bytes, 0) },
          },
        });
      }

      if (parts[1] === 'cards' && parts.length === 5) {
        const [, , cardId, side, voice] = parts;
        const key = `${cardId}|${side}|${voice}`;
        const card = fake.findCard(cardId);
        if (method === 'PUT') {
          if (fake.uploadDelayMs) await new Promise((r) => setTimeout(r, fake.uploadDelayMs));
          if (!card) return send(route, 404, { message: 'Card not found' });
          const buf = req.postDataBuffer() || Buffer.alloc(0);
          const mime = (req.headers()['content-type'] || '').split(';')[0].trim();
          const hash = url.searchParams.get('content_hash');
          fake.uploads.push({ cardId, side, voice, contentHash: hash, mime, bytes: buf.length, body: buf });
          if (!['audio/ogg', 'audio/mpeg'].includes(mime)) return send(route, 415, { message: 'bad type' });
          if (buf.length > 200 * 1024) return send(route, 413, { message: 'too large' });
          if (hash !== card.content_hash) return send(route, 409, { message: 'stale', error: 'stale' });
          fake.clips.set(key, { content_hash: hash, mime, bytes: buf.length, body: buf });
          return send(route, 201, { success: true, data: { card_id: cardId, side, voice, content_hash: hash, mime, bytes: buf.length } });
        }
        if (method === 'GET') {
          const clip = fake.clips.get(key);
          if (!clip || !card) return send(route, 404, { message: 'Clip not found' });
          return route.fulfill({ status: 200, contentType: clip.mime, headers: mockApi.cors(), body: clip.body });
        }
      }
      return send(route, 404, { message: 'not faked' });
    },
  });

  return fake;
}

module.exports = { installCardAudioMock, contentHash };
