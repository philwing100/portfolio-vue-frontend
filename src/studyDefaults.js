// The sample folders and decks a logged-out visitor starts with, before anything is saved to
// localStorage ('study-data'). Shared by Study.vue and SetEditor.vue, so whichever page writes
// 'study-data' first keeps them (T-024: saving a first deck used to write
// { folders: [], sets: [deck] } and wipe the samples, including the deck's own folder).

export const DEFAULT_FOLDERS = [
  { id: 1, title: 'Languages',        color: '#4CAF50', parentFolderId: null },
  { id: 2, title: 'Computer Science', color: '#2196F3', parentFolderId: null },
];

export const DEFAULT_SETS = [
  {
    id: 1, title: 'Spanish Vocabulary', folderId: 1,
    options: { newPerDay: 20, orderMode: 'random' },
    cards: [
      { id: 1, front: 'Hello',     back: 'Hola',    anki: null },
      { id: 2, front: 'Goodbye',   back: 'Adiós',   anki: null },
      { id: 3, front: 'Thank you', back: 'Gracias', anki: null },
    ],
  },
  {
    id: 2, title: 'Data Structures', folderId: 2,
    options: { newPerDay: 10, orderMode: 'sequential' },
    cards: [
      { id: 1, front: 'Stack', back: 'LIFO — last in, first out',  anki: null },
      { id: 2, front: 'Queue', back: 'FIFO — first in, first out', anki: null },
    ],
  },
];

/** A fresh copy of the starting data: { folders, sets }. */
export function defaultStudyData() {
  return JSON.parse(JSON.stringify({ folders: DEFAULT_FOLDERS, sets: DEFAULT_SETS }));
}
