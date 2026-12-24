// Long test data for every routed page (T-040): enough decks, cards, habits and tasks that each page
// is taller than the screen, so the page-scroll checks (e2e/page-scroll.spec.js) mean something.
const { ymd } = require('./fixtures');

const range = (n) => Array.from({ length: n }, (_, i) => i + 1);

/** Logged-out flashcards (localStorage 'study-data'): 3 folders, 24 decks, deck 1 has 40 cards. */
const LONG_DECK_ID = 1;
const STUDY_DATA = {
  folders: range(3).map((i) => ({ id: i, title: `Folder ${i}`, color: '#4CAF50', parentFolderId: null })),
  sets: range(24).map((i) => ({
    id: i,
    title: i === LONG_DECK_ID ? 'Long deck' : `Deck ${i}`,
    folderId: i >= 2 && i <= 8 ? 1 : null, // folder 1 holds 7 decks; the long one and 16 more are at the top level
    cards: range(i === LONG_DECK_ID ? 40 : 3).map((n) => ({ id: i * 100 + n, front: `Front ${i}.${n}`, back: `Back ${i}.${n}`, anki: null })),
  })),
};

/** Logged-out habits (localStorage 'streaks'), 12 of them. */
const today = ymd();
const HABITS = range(12).map((i) => ({
  id: i, title: `Habit ${i}`, goal: 5, currentStreak: 1, highestStreak: 2, days: 127, lastUpdated: today, color: '#00BFFF',
}));
/** The same habits as the backend returns them (logged in). */
const HABIT_ROWS = HABITS.map((h) => ({
  streak_id: h.id, title: h.title, goal: h.goal, current_streak: 1, highest_streak: 2, days: 127, last_updated: today,
}));

/** A day with 30 tasks in its first list. */
const LONG_DAY = [
  { title: 'Daily List', visible: true, color: '#1f8a70', items: range(30).map((n) => ({ textString: `Task ${n}`, complete: false })) },
  { title: 'Second List', visible: true, color: '#8a1f70', items: [] },
];

/** Logged-in flashcards: the root folder view lists 24 decks; deck LONG_SET_ID has 40 cards. */
const LONG_SET_ID = '7d0c1d4e-1111-4e7a-9a63-0000000000aa';
function fakeLongStudyApi(mockApi) {
  const json = (route, data) => route.fulfill({
    status: 200, contentType: 'application/json', headers: mockApi.cors(), body: JSON.stringify({ success: true, data }),
  });
  const set = (i) => ({
    set_id: i === 1 ? LONG_SET_ID : `7d0c1d4e-1111-4e7a-9a63-0000000001${String(i).padStart(2, '0')}`,
    user_id: 1, title: i === 1 ? 'Long deck' : `Deck ${i}`, description: null, tags: [], folder_id: null, card_count: i === 1 ? 40 : 3,
  });
  const cards = range(40).map((n) => ({
    card_id: `7d0c1d4e-2222-4e7a-9a63-0000000000${String(n).padStart(2, '0')}`, set_id: LONG_SET_ID, user_id: 1,
    term: `Front ${n}`, definition: `Back ${n}`, content_hash: 'x'.repeat(64), ease_factor: '2.50', interval_days: 0,
    repetitions: 0, due_date: today, last_reviewed: null,
  }));
  mockApi.on('GET', '/flashcards/folders/root', (route) => json(route, { folder: null, subfolders: [], sets: range(24).map(set) }));
  mockApi.on('GET', `/flashcards/sets/${LONG_SET_ID}`, (route) => json(route, { ...set(1), cards }));
}

/** Seeds this device's localStorage once per test (not again on reload). */
async function seedDevice(page, { study = true, habits = true, lists = true } = {}) {
  await page.addInitScript(([s, h, day, l, date]) => {
    if (sessionStorage.getItem('__e2e_long_pages')) return;
    if (s) localStorage.setItem('study-data', JSON.stringify(s));
    if (h) localStorage.setItem('streaks', JSON.stringify({ habits: h }));
    if (l) localStorage.setItem(`dashboard-list-object:${date}`, JSON.stringify({ parent_page: 'dashboard', date, lists: day, timestamp: new Date().toISOString() }));
    localStorage.setItem('dashboard:calendarView', 'day');
    sessionStorage.setItem('__e2e_long_pages', '1');
  }, [study ? STUDY_DATA : null, habits ? HABITS : null, LONG_DAY, lists, today]);
}

module.exports = { STUDY_DATA, LONG_DECK_ID, HABITS, HABIT_ROWS, LONG_DAY, LONG_SET_ID, fakeLongStudyApi, seedDevice };
