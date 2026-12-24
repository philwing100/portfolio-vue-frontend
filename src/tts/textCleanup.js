// T-018: turn card text into something a TTS voice reads well.
// Pure functions (no imports) so they are unit-tested in Node (e2e/car-audio-unit.spec.js).

/** Longest cleaned text that is rendered. Longer card sides are skipped with a warning. */
export const MAX_SPEECH_CHARS = 500;

const ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…',
  rarr: '→', larr: '←', harr: '↔', times: '×', divide: '÷', deg: '°', le: '≤', ge: '≥', ne: '≠', asymp: '≈',
};

function decodeEntities(s) {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, name) => (name.toLowerCase() in ENTITIES ? ENTITIES[name.toLowerCase()] : m));
}

function stripHtml(s) {
  return s
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|tr|blockquote)>/gi, '\n')
    .replace(/<\/?(sub|sup|b|i|em|strong|u|span|small|mark|code)\b[^>]*>/gi, '') // inline: no gap
    .replace(/<\/?[a-z][^>]*>/gi, ' ');
}

function stripMarkdown(s) {
  return s
    .replace(/```[^\n]*\n([\s\S]*?)```/g, '$1')         // fenced code: keep the code text
    .replace(/`([^`]+)`/g, '$1')                         // inline code
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')            // images: alt text
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')             // links: link text
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')                  // headings
    .replace(/^\s{0,3}>\s?/gm, '')                       // block quotes
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+/gm, '')           // list bullets / numbers
    .replace(/^\s*(?:[-*_]\s*){3,}$/gm, '')              // horizontal rules
    .replace(/^\s*\|?(?:\s*:?-+:?\s*\|)+\s*:?-*:?\s*$/gm, '') // table separator rows
    .replace(/\s*\|\s*/g, ', ')                          // table cells
    .replace(/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, '$2')     // bold
    .replace(/(^|[^\w*])\*(?=\S)([^*\n]*?\S)\*(?!\w)/g, '$1$2') // *italic*
    .replace(/(^|[^\w_])_(?=\S)([^_\n]*?\S)_(?!\w)/g, '$1$2')   // _italic_
    .replace(/~~(?=\S)([\s\S]*?\S)~~/g, '$1');           // strikethrough
}

// Symbols a voice would skip or misread. Order matters (multi-char arrows first).
const SYMBOLS = [
  [/\bC\+\+/g, 'C plus plus'],
  [/\b([CF])#/g, '$1 sharp'],
  [/<->|↔/g, ' to and from '],
  [/->|=>|→|⟶/g, ' to '],
  [/<-|←/g, ' from '],
  [/≈|~(?=\s*\d)/g, ' about '],
  [/≠|!=/g, ' is not equal to '],
  [/≤|<=/g, ' is at most '],
  [/≥|>=/g, ' is at least '],
  [/(\d)\s*×\s*(\d)/g, '$1 times $2'],
  [/×/g, ' times '],
  [/÷/g, ' divided by '],
  [/±/g, ' plus or minus '],
  [/(\d)\s*°\s*C\b/g, '$1 degrees Celsius'],
  [/(\d)\s*°\s*F\b/g, '$1 degrees Fahrenheit'],
  [/°/g, ' degrees '],
  [/(\d)\s*%/g, '$1 percent'],
  [/%/g, ' percent '],
  [/&/g, ' and '],
  [/(\w)\s*@\s*(\w)/g, '$1 at $2'],
  [/#(\d)/g, 'number $1'],
  [/(\d)\s*\+\s*(\d)/g, '$1 plus $2'],
  [/(\d)\s*=\s*(\d)/g, '$1 equals $2'],
  [/\s=\s/g, ' equals '],
  [/(\d)\s*\/\s*(\d)/g, '$1 over $2'],
  [/(\w)\/(\w)/g, '$1 slash $2'],
  [/…/g, '...'],
  [/[“”„]/g, '"'],
  [/[‘’]/g, "'"],
  [/[–—]/g, ', '],
  [/\s-\s/g, ', '],
];

/**
 * Clean card text for speech.
 * @returns {{ text: string, chars: number, empty: boolean, tooLong: boolean }}
 */
export function cleanForSpeech(input, { maxChars = MAX_SPEECH_CHARS } = {}) {
  let s = String(input ?? '');
  s = stripHtml(s);
  s = decodeEntities(s);
  s = stripMarkdown(s);
  s = s.replace(/https?:\/\/\S+|www\.\S+/gi, ' link ');
  s = s.replace(/\p{Extended_Pictographic}️?/gu, ' ');
  for (const [re, to] of SYMBOLS) s = s.replace(re, to);
  s = s.replace(/\*/g, '').replace(/[_~^`|\\{}[\]<>#]/g, ' '); // leftover markup characters
  // Line breaks become sentence breaks unless the line already ends in punctuation.
  s = s.split(/\n+/).map((l) => l.trim()).filter(Boolean)
    .map((l, i, all) => (i < all.length - 1 && !/[.!?:;,]$/.test(l) ? `${l}.` : l))
    .join(' ');
  s = s.replace(/\s+/g, ' ')
    .replace(/\s+([.,!?;:])/g, '$1')
    .replace(/([,;:])(?:\s*[,;:])+/g, '$1')
    .replace(/^[\s.,;:]+/, '')
    .trim();
  const empty = !/[\p{L}\p{N}]/u.test(s);
  return { text: empty ? '' : s, chars: s.length, empty, tooLong: s.length > maxChars };
}
