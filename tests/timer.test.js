import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createState, formatTime, remainingSeconds, restoreState, transition } from '../web/timer.js';

const toggle = (state, now) => transition(state, { type: 'toggle' }, now);
const tick = (state, now) => transition(state, { type: 'tick' }, now);
const configure = (state, settings, now) => transition(state, { type: 'settings', settings }, now);

test('an idle timer starts a 25-minute focus and ticks without rewriting its state', () => {
  const ready = createState();
  assert.deepEqual(ready.settings, { focus: 25, short: 5, long: 15, sound: true });
  const running = toggle(ready, 1000);
  assert.equal(running.deadline, 1501000);
  assert.equal(tick(running, 1999), running);
  assert.equal(remainingSeconds(running, 1999), 1500);
  assert.equal(remainingSeconds(running, 2000), 1499);
  assert.equal(ready.status, 'ready');
});

test('pausing and restoring preserve fractions of a second across a long interruption', () => {
  const paused = toggle(toggle(createState(), 0), 1250);
  assert.equal(paused.status, 'paused');
  assert.equal(paused.deadline, null);
  assert.equal(remainingSeconds(paused, 3000000), 1499);
  const restored = restoreState(JSON.stringify(paused), 3000000);
  assert.deepEqual(restored, paused);
  assert.equal(toggle(restored, 3000000).deadline, 4498750);
});

test('waking after the deadline settles one focus and waits for a manual break start', () => {
  const running = toggle(createState(), 0);
  assert.deepEqual(restoreState(running, 1200), running);
  const next = restoreState(running, 86400000);
  assert.equal(next.phase, 'short');
  assert.equal(next.status, 'ready');
  assert.equal(next.completed, 1);
  assert.equal(next.remaining, 300);
  assert.equal(tick(next, 2 * 86400000), next);
  assert.deepEqual(restoreState(next, 3 * 86400000), next);
  assert.deepEqual(toggle(running, running.deadline), next);
});

test('each fourth completed focus offers a long break, then returns to focus', () => {
  let state = createState();
  let now = 0;
  for (let round = 1; round <= 8; round += 1) {
    state = toggle(state, now);
    now = state.deadline;
    state = tick(state, now);
    assert.equal(state.completed, round);
    assert.equal(state.phase, round % 4 === 0 ? 'long' : 'short');
    assert.equal(state.remaining, round % 4 === 0 ? 900 : 300);
    state = toggle(state, now);
    now = state.deadline;
    state = tick(state, now);
    assert.equal(state.phase, 'focus');
    assert.equal(state.status, 'ready');
  }
});

test('settings update a ready timer and preserve in-progress or paused session lengths', () => {
  let ready = configure(createState(), { focus: 30, sound: false }, 0);
  assert.equal(ready.remaining, 1800);
  assert.equal(ready.settings.sound, false);
  let running = toggle(ready, 0);
  running = configure(running, { focus: 15, short: 7 }, 1000);
  assert.equal(running.deadline, 1800000);
  const paused = configure(toggle(running, 2000), { focus: 12 }, 5000);
  assert.equal(paused.remaining, 1798);
  ready = transition(paused, { type: 'reset' }, 5000);
  assert.equal(ready.status, 'ready');
  assert.equal(ready.remaining, 720);
  assert.equal(tick(running, running.deadline).remaining, 420);
});

test('invalid preferences and corrupt or missing stored sessions recover safely', () => {
  for (const raw of [null, 'broken', [], '{}']) assert.deepEqual(restoreState(raw, 0), createState());
  const invalid = configure(createState(), { focus: Infinity, short: -1, long: 0.5, sound: 'false' }, 0);
  assert.deepEqual(invalid, createState());
  assert.equal(configure(createState(), { focus: 180 }, 0).remaining, 10800);
  assert.equal(configure(createState(), { focus: 181 }, 0).remaining, 1500);
  const missingDeadline = { ...createState(), status: 'running', deadline: null };
  assert.deepEqual(restoreState(missingDeadline, 0), createState());
});

test('display uses padded, stable minutes and seconds, even on longer custom sessions', () => {
  assert.equal(formatTime(0), '00:00');
  assert.equal(formatTime(59), '00:59');
  assert.equal(formatTime(60), '01:00');
  assert.equal(formatTime(10800), '180:00');
});
