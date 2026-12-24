import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, readiness, training } from '../public/summary.js';

const TODAY = '2026-12-24';
const days = (last = {}) => Array.from({ length: 30 }, (_, i) => ({ id: addDays(TODAY, -i), sleepSecs: 7.5 * 3600, hrv: 60 + i % 3, restingHR: 48, ctl: 40, atl: 42, ...(i ? {} : last) }));
const level = last => readiness({ wellness: days(last) }, TODAY).level;

test('normal readings mean go, one bad reading means easy, two mean rest', () => {
  assert.equal(level({}), 'go');
  assert.equal(level({ sleepSecs: 5 * 3600 }), 'easy');
  assert.equal(level({ sleepSecs: 5 * 3600, restingHR: 56 }), 'rest');
  assert.equal(level({ hrv: 45 }), 'easy');
  assert.equal(level({ atl: 70 }), 'easy');
});

test('gives no verdict without readings from today or yesterday', () => {
  assert.equal(readiness({ wellness: [] }, TODAY).level, 'unknown');
  assert.equal(readiness({ wellness: days().slice(2) }, TODAY).level, 'unknown');
  assert.equal(readiness({ wellness: [{ id: TODAY, ctl: 40, atl: 70 }] }, TODAY).level, 'unknown');
});

test('falls back to yesterday and says so', () => {
  const r = readiness({ wellness: days().slice(1) }, TODAY);
  assert.equal(r.level, 'go');
  assert.equal(r.signals[0].day, '2026-12-23');
});

test('does not call a reading normal before there is a week of history', () => {
  const r = readiness({ wellness: days().slice(0, 5) }, TODAY);
  assert.deepEqual(r.signals.map(s => s.key), ['sleep', 'load']);
});

const run = (day, extra = {}) => ({ type: 'Run', start_date_local: `${day}T07:00:00`, moving_time: 3600, distance: 10000, ...extra });

test('adds up the last 7 days by sport and compares with the 4 weeks before', () => {
  const activities = [run(TODAY), run('2026-12-18'), run('2026-12-17'), run('2026-12-10'), run('2026-12-03'), run('2026-11-26'), run('2026-11-10'),
    { type: 'WeightTraining', start_date_local: '2026-12-20T18:00:00', moving_time: 1800 }];
  const t = training({ activities }, TODAY);
  assert.equal(t.week.count, 3);
  assert.deepEqual(t.week.sports.Run, { count: 2, seconds: 7200, meters: 20000 });
  assert.equal(t.usual, 3600);
  assert.equal(t.weeks.length, 8);
});

test('makes no comparison without a month of history', () => {
  assert.equal(training({ activities: [run(TODAY)] }, TODAY).usual, null);
});

test('notices when every workout is withheld because it came through Strava', () => {
  const t = training({ activities: [{ id: '1', start_date_local: `${TODAY}T07:00:00`, type: null, source: 'STRAVA' }] }, TODAY);
  assert.equal(t.hidden, true);
  assert.equal(t.recent.length, 0);
});

test('date steps survive month ends and clock changes', () => {
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(addDays('2026-11-02', -1), '2026-11-01');
});
