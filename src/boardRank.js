// Board ranking (T-058): the order of cards within a board column, kept on the items as
// `boardRank` (a number; lower = higher up). Only the board reads it: the dashboard lists keep
// their own item order.
//
// - A column shows its ranked cards by `boardRank`, then the cards without one in list/item order,
//   so a day nobody has reordered looks as it always did.
// - Moving a card gives only that card a rank between its new neighbours (fractional). When that
//   isn't possible (the neighbour above has no rank, or the gap is too small) the column is
//   renumbered in its new order.
// - The neighbours are the cards the column *shows*, so a filtered column (T-059) ranks against
//   the visible cards.
// No imports: Node-testable.

export const RANK_STEP = 1024;
export const MIN_RANK_GAP = 1e-6;

/** An item's board rank, or null if it has none (older items, or never reordered). */
export function rankOf(item) {
  const rank = item && item.boardRank;
  return typeof rank === 'number' && Number.isFinite(rank) ? rank : null;
}

/**
 * `cards` (each with `rank`, number or null, in list/item order) in board order: ranked cards by
 * rank, then the unranked ones; ties keep their given order. Returns a new array.
 */
export function sortByRank(cards) {
  return cards
    .map((card, index) => ({ card, index }))
    .sort((a, b) => {
      const ra = a.card.rank;
      const rb = b.card.rank;
      if (ra == null && rb == null) return a.index - b.index;
      if (ra == null) return 1;
      if (rb == null) return -1;
      return ra - rb || a.index - b.index;
    })
    .map(({ card }) => card);
}

/**
 * New ranks for putting the card `movedKey` at `index` of `neighbours`: the cards the target
 * column shows, in board order, without the moved card (each `{ key, rank }`).
 * Returns `{ [key]: rank }`: only the moved card, or every card of the column when it has to be
 * renumbered (ranks RANK_STEP, 2 * RANK_STEP, ... in the new order).
 */
export function rankMove(neighbours, movedKey, index) {
  const at = Math.max(0, Math.min(index, neighbours.length));
  const above = neighbours[at - 1] || null;
  const below = neighbours[at] || null;
  const up = above ? above.rank : null;
  const down = below ? below.rank : null;
  // unranked cards sort after ranked ones, so a ranked card can't go below an unranked one
  if (!above || up != null) {
    if (up == null && down == null) return { [movedKey]: RANK_STEP };
    if (up == null) return { [movedKey]: down - RANK_STEP };
    if (down == null) return { [movedKey]: up + RANK_STEP };
    if (down - up > MIN_RANK_GAP * 2) return { [movedKey]: up + (down - up) / 2 };
  }
  const order = [...neighbours.slice(0, at).map((c) => c.key), movedKey, ...neighbours.slice(at).map((c) => c.key)];
  return Object.fromEntries(order.map((key, i) => [key, (i + 1) * RANK_STEP]));
}
