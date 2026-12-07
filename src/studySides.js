// Which side of a card is shown/read first (T-017).
//
// Cards are stored as { front: term, back: definition }. A deck can set its own prompt side
// (set.studySettings.promptSide: 'term' | 'definition' | null); null follows the global
// "Start with side" study setting (studySettings.startWith: 'front' = term, 'back' = definition).
// Session cards carry their deck's choice as card.promptSide, so mixed-deck sessions work per card.

export const PROMPT_SIDES = ['term', 'definition'];

/** The global default as a prompt side. */
export function defaultPromptSide(settings) {
  return settings && settings.startWith === 'back' ? 'definition' : 'term';
}

/** The side to show first for a session card. */
export function promptSideFor(card, settings) {
  return PROMPT_SIDES.includes(card && card.promptSide) ? card.promptSide : defaultPromptSide(settings);
}

/**
 * The card as it should be displayed: `front` is shown first. Definition-first cards are
 * swapped and get matching face labels; term-first cards are returned unchanged.
 */
export function orientCard(card, settings) {
  if (!card) return card;
  if (promptSideFor(card, settings) !== 'definition') return card;
  return { ...card, front: card.back, back: card.front, frontLabel: 'Definition', backLabel: 'Term' };
}

/** `promptSide` for a deck's settings, or null (= follow the global default). */
export function deckPromptSide(set) {
  const side = set && set.studySettings && set.studySettings.promptSide;
  return PROMPT_SIDES.includes(side) ? side : null;
}
