// T-051: unit tests (Node only, no browser) for src/quickAddParse.js, the quick-add line parser.
const { test, expect } = require('@playwright/test');
const { parseQuickAdd, formatTime } = require('../src/quickAddParse.js');

// Node-only: run once, in the desktop project (isMobile is a config option, no browser is started).
test.skip(({ isMobile }) => isMobile, 'Node-only unit tests run once');

const parsed = (text) => {
  const { chips, ...rest } = parseQuickAdd(text);
  return rest;
};

test('a start time with am/pm, a colon, or "at"/"@"', () => {
  expect(parsed('Gym 6pm')).toEqual({ text: 'Gym', startTime: '6:00pm', endTime: null, minutes: null });
  expect(parsed('Gym 6:30 pm')).toMatchObject({ text: 'Gym', startTime: '6:30pm' });
  expect(parsed('Call 18:30')).toMatchObject({ text: 'Call', startTime: '6:30pm' });
  expect(parsed('Standup at 9')).toMatchObject({ text: 'Standup', startTime: '9:00am' });
  expect(parsed('Lunch @12')).toMatchObject({ text: 'Lunch', startTime: '12:00pm' });
  expect(parsed('Review 12am')).toMatchObject({ startTime: '12:00am' });
  expect(parsed('Review 9 a.m.')).toMatchObject({ text: 'Review', startTime: '9:00am' });
});

test('no am/pm: 1-6 is the afternoon, 7-11 the morning', () => {
  expect(parsed('Dentist at 3')).toMatchObject({ startTime: '3:00pm' });
  expect(parsed('Sync 1:30')).toMatchObject({ startTime: '1:30pm' });
  expect(parsed('Run at 7')).toMatchObject({ startTime: '7:00am' });
});

test('a duration', () => {
  expect(parsed('Read 45m')).toEqual({ text: 'Read', startTime: null, endTime: null, minutes: 45 });
  expect(parsed('Read 45 min')).toMatchObject({ minutes: 45 });
  expect(parsed('Read for 30 mins')).toMatchObject({ text: 'Read', minutes: 30 });
  expect(parsed('Deep work 1h')).toMatchObject({ text: 'Deep work', minutes: 60 });
  expect(parsed('Deep work 1.5h')).toMatchObject({ minutes: 90 });
  expect(parsed('Deep work 1h30m')).toMatchObject({ minutes: 90 });
  expect(parsed('Deep work 1h 15m')).toMatchObject({ minutes: 75 });
  expect(parsed('Hike 2 hours')).toMatchObject({ text: 'Hike', minutes: 120 });
});

test('a start time and a duration give the end', () => {
  expect(parsed('Gym 6pm 45m')).toEqual({ text: 'Gym', startTime: '6:00pm', endTime: '6:45pm', minutes: 45 });
  expect(parsed('Gym 45m at 11:30pm')).toEqual({ text: 'Gym', startTime: '11:30pm', endTime: '12:15am', minutes: 45 });
});

test('a range sets start, end and duration; a missing am/pm is inferred', () => {
  expect(parsed('Meeting 9-10am')).toEqual({ text: 'Meeting', startTime: '9:00am', endTime: '10:00am', minutes: 60 });
  expect(parsed('Meeting 9:30–10:15')).toEqual({ text: 'Meeting', startTime: '9:30am', endTime: '10:15am', minutes: 45 });
  expect(parsed('Workshop 11-1pm')).toEqual({ text: 'Workshop', startTime: '11:00am', endTime: '1:00pm', minutes: 120 });
  expect(parsed('Class 2pm to 3:30pm')).toMatchObject({ text: 'Class', startTime: '2:00pm', endTime: '3:30pm', minutes: 90 });
  expect(parsed('Focus from 10 - 2pm')).toMatchObject({ text: 'Focus', startTime: '10:00am', endTime: '2:00pm' });
});

test('plain numbers and look-alikes stay in the title', () => {
  for (const text of ['Read 3 chapters', 'Buy 9 apples', 'Pages 3-4', 'Room 101', 'Run 5k', 'Call 555 1234']) {
    expect(parseQuickAdd(text)).toEqual({ text, startTime: null, endTime: null, minutes: null, chips: [] });
  }
  expect(parsed('Meeting 10-9am')).toMatchObject({ startTime: null, endTime: null }); // end before start
  expect(parsed('Meeting 25:00')).toMatchObject({ startTime: null });
});

test('nothing is parsed if no title would be left', () => {
  expect(parseQuickAdd('6pm')).toEqual({ text: '6pm', startTime: null, endTime: null, minutes: null, chips: [] });
  expect(parseQuickAdd('  at 9 45m ')).toMatchObject({ text: 'at 9 45m', startTime: null });
  expect(parseQuickAdd('')).toMatchObject({ text: '', chips: [] });
  expect(parseQuickAdd(null)).toMatchObject({ text: '', chips: [] });
});

test('spacing and punctuation are tidied; chips describe what was found', () => {
  expect(parseQuickAdd('  Gym ,  6pm  with Sam 45m ')).toEqual({
    text: 'Gym, with Sam',
    startTime: '6:00pm',
    endTime: '6:45pm',
    minutes: 45,
    chips: [{ kind: 'time', label: '6:00pm' }, { kind: 'duration', label: '45 min' }],
  });
  expect(parseQuickAdd('Plan 9-10:30am').chips).toEqual([{ kind: 'range', label: '9:00am–10:30am' }]);
  expect(parseQuickAdd('Hike 2h 30m').chips).toEqual([{ kind: 'duration', label: '2 h 30 min' }]);
});

test('formatTime wraps past midnight', () => {
  expect(formatTime(0)).toBe('12:00am');
  expect(formatTime(12 * 60)).toBe('12:00pm');
  expect(formatTime(24 * 60 + 15)).toBe('12:15am');
});
