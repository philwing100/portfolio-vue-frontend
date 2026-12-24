// T-042: Node-only unit tests for src/backupFormat.js: the file check accepts what T-035 writes and
// rejects the bad cases; the device restore plan never touches the token or the queues.
const { test, expect } = require('@playwright/test');
const {
  validateBackupFile, parseBackupText, readDeviceData, planDeviceRestore, applyDeviceRestore, serverPart,
  previewText, restoredText, BACKUP_FORMAT, BACKUP_VERSION,
} = require('../src/backupFormat.js');

test.skip(({ isMobile }) => isMobile, 'Node-only unit tests run once');

/** A minimal localStorage. */
function fakeStorage(entries = {}) {
  const m = new Map(Object.entries(entries));
  return {
    get length() { return m.size; },
    key: (i) => [...m.keys()][i] ?? null,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
    dump: () => Object.fromEntries(m),
  };
}

/** What T-035 writes when logged in: the GET /export body plus readDeviceData(localStorage). */
function t035Backup() {
  const storage = fakeStorage({
    token: 'jwt', 'backup:lastExportedAt': '2026-12-01T00:00:00.000Z',
    siteColors: JSON.stringify({ primary: 'black', secondary: '#343541', accent: 'white' }),
    'dashboard-list-object:2026-12-01': JSON.stringify({ parent_page: 'dashboard', date: '2026-12-01', lists: [] }),
    'lifecalendar-birth-date': '1990-01-01',
  });
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: '2026-12-02T00:00:00.000Z',
    account: { email: 'a@example.com' },
    lists: [
      { parent_page: 'dashboard', date: '2026-12-01', lists: [{ title: 'Today', items: [] }], timestamp: '2026-12-01T00:00:00.000Z', last_modified: '2026-12-01T00:00:00.000Z' },
      { parent_page: null, date: null, lists: [], timestamp: null, last_modified: null, title: 'legacy' },
    ],
    streaks: [{ streak_id: 1, title: 'Read' }],
    flashcards: { folders: [], sets: [], cards: [] },
    googleCalendar: { connected: false, email: null, settings: {} },
    device: readDeviceData(storage),
  };
}

test('accepts T-035 backups, logged in and logged out; the device part never has the token', () => {
  const backup = t035Backup();
  expect(backup.device.localStorage.token).toBeUndefined();
  expect(validateBackupFile(backup)).toEqual({ ok: true });
  const loggedOut = { format: BACKUP_FORMAT, version: 1, exportedAt: 'x', account: null, device: backup.device };
  expect(validateBackupFile(loggedOut)).toEqual({ ok: true });
  expect(parseBackupText(JSON.stringify(backup)).check).toEqual({ ok: true });
});

test('rejects the bad cases with a reason and a path', () => {
  const base = t035Backup();
  const cases = [
    [null, 'not_backup', 'format'],
    [[], 'not_backup', 'format'],
    [{ hello: 'world' }, 'not_backup', 'format'],
    [{ ...base, format: 'other' }, 'not_backup', 'format'],
    [{ ...base, version: '1' }, 'not_backup', 'version'],
    [{ ...base, version: 0 }, 'not_backup', 'version'],
    [{ ...base, version: 2 }, 'newer_version', 'version'],
    [{ ...base, lists: {} }, 'bad_shape', 'lists'],
    [{ ...base, lists: [{ parent_page: 'dashboard', date: '12/01/2026', lists: [] }] }, 'bad_shape', 'lists[0].date'],
    [{ ...base, lists: [{ parent_page: 'dashboard', date: '2026-12-01', lists: 'x' }] }, 'bad_shape', 'lists[0].lists'],
    [{ ...base, streaks: {} }, 'bad_shape', 'streaks'],
    [{ ...base, flashcards: { cards: {} } }, 'bad_shape', 'flashcards.cards'],
    [{ ...base, device: { localStorage: [] } }, 'bad_shape', 'device.localStorage'],
    [{ format: BACKUP_FORMAT, version: 1, device: { localStorage: {} } }, 'empty', null],
  ];
  for (const [file, reason, path] of cases) {
    const result = validateBackupFile(file);
    expect(result, JSON.stringify(file)?.slice(0, 80)).toMatchObject({ ok: false, reason, path });
    expect(result.message).toBeTruthy();
  }
  expect(parseBackupText('{ nope').check).toMatchObject({ ok: false, reason: 'not_json' });
});

test('device plan: never the token or the review queue; signed in, not the server caches', () => {
  const file = {
    format: BACKUP_FORMAT, version: 1,
    device: {
      localStorage: {
        token: 'x', 'refresh_token': 'y', 'study-review-queue': [], 'study-offline-decks': {},
        siteColors: { primary: '#000' }, 'lifecalendar-birth-date': '1985-01-01', 'board:view': 'board',
        'dashboard-list-object:2026-12-01': { lists: [] }, backlog: { items: [] }, 'recurring-tasks': {}, streaks: {},
      },
    },
  };
  const storage = fakeStorage({ 'lifecalendar-birth-date': '1990-01-01', 'board:view': 'board' });
  const out = planDeviceRestore(file, storage, { loggedIn: false });
  expect(out.skipped.sort()).toEqual(['refresh_token', 'study-offline-decks', 'study-review-queue', 'token']);
  expect(out.add).toEqual(['backlog', 'dashboard-list-object:2026-12-01', 'recurring-tasks', 'siteColors', 'streaks']);
  expect(out.conflict).toEqual(['lifecalendar-birth-date']);
  expect(out.identical).toEqual(['board:view']);

  const signedIn = planDeviceRestore(file, storage, { loggedIn: true });
  expect(signedIn.add).toEqual(['siteColors']);
  expect(signedIn.skipped).toEqual(expect.arrayContaining(['backlog', 'dashboard-list-object:2026-12-01', 'recurring-tasks', 'streaks', 'token']));
});

test('applying the device plan: keep writes only new keys, replace also the differing ones, never the token', () => {
  const file = { format: BACKUP_FORMAT, version: 1, device: { localStorage: { a: { x: 1 }, b: 'text', token: 'evil' } } };
  const storage = fakeStorage({ b: 'old' });
  const plan = planDeviceRestore(file, storage);
  expect(applyDeviceRestore(file, plan, storage, 'keep')).toEqual(['a']);
  expect(storage.dump()).toEqual({ a: '{"x":1}', b: 'old' });
  expect(applyDeviceRestore(file, plan, storage, 'replace')).toEqual(['a', 'b']);
  expect(storage.getItem('b')).toBe('text');
  // even a hand-made plan can't write the token
  applyDeviceRestore(file, { add: ['token'], conflict: [] }, storage);
  expect(storage.getItem('token')).toBeNull();
});

test('serverPart leaves the device block out and carries the policy', () => {
  const body = serverPart(t035Backup(), 'replace');
  expect(body.device).toBeUndefined();
  expect(body.policy).toEqual({ lists: 'replace' });
  expect(serverPart(t035Backup(), 'anything').policy).toEqual({ lists: 'keep' });
});

test('preview and summary text', () => {
  const devicePlan = { add: [], identical: [], conflict: [], skipped: [] };
  const plan = (over = {}) => ({
    lists: { add: 13, addDays: 12, identical: 4, conflict: 4, conflictDates: ['a', 'b', 'c'], conflictPages: ['backlog'], ...over },
    streaks: { add: 2, identical: 0, conflict: 0 },
    flashcards: { folders: { add: 1 }, sets: { add: 1 }, cards: { add: 40 }, remapped: 0, skippedCards: 0 },
  });
  expect(previewText({ serverPlan: plan(), devicePlan }))
    .toBe("Adds 12 days, 2 habits, 1 deck (40 cards). 3 days and the backlog differ from what's here now.");
  expect(previewText({ serverPlan: plan({ conflict: 1, conflictDates: ['a'], conflictPages: [] }), devicePlan }))
    .toBe("Adds 12 days, 2 habits, 1 deck (40 cards). 1 day differs from what's here now.");
  expect(previewText({ serverPlan: plan({ conflict: 0, conflictDates: [], conflictPages: [] }), devicePlan: { ...devicePlan, add: ['siteColors'] } }))
    .toBe('Adds 12 days, 2 habits, 1 deck (40 cards). Nothing here differs from the backup. Also 1 setting on this device.');
  expect(previewText({ devicePlan: { add: ['dashboard-list-object:x', 'siteColors', 'y'], identical: [], conflict: [], skipped: [] } }))
    .toBe('Adds 1 day and 2 other items on this device. Nothing here differs from the backup.');
  expect(restoredText({ applied: { lists: { added: 12, replaced: 3 }, streaks: { added: 2 }, flashcards: { sets: { added: 1 }, cards: { added: 40 } } }, deviceKeys: [] }))
    .toBe('Restored: 12 days added, 3 replaced, 2 habits, 1 deck (40 cards).');
  expect(restoredText({ deviceKeys: ['a', 'b'] })).toBe('Restored: 2 items on this device.');
});
