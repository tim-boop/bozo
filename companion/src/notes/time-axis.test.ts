import assert from 'node:assert/strict';
import test from 'node:test';

import { clockLabel, timeTicks } from './time-axis.ts';

test('short clips keep useful, evenly-spaced ticks', () => {
  assert.deepEqual(timeTicks(3), [0, 1, 2, 3]);
  assert.deepEqual(timeTicks(9), [0, 5, 9]);
  assert.deepEqual(timeTicks(12), [0, 5, 10, 12]);
});

test('longer clips step up to half-minute ticks', () => {
  assert.deepEqual(timeTicks(30), [0, 10, 20, 30]);
  assert.deepEqual(timeTicks(45), [0, 15, 30, 45]);
  assert.deepEqual(timeTicks(60), [0, 15, 30, 45, 60]);
});

test('a duration just past a tick still ends on the real clip length', () => {
  assert.deepEqual(timeTicks(61), [0, 30, 60, 61]);
});

test('a missing or tiny duration still has a zero tick', () => {
  assert.deepEqual(timeTicks(0), [0]);
  assert.deepEqual(timeTicks(-4), [0]);
  assert.deepEqual(timeTicks(0.4), [0]);
});

test('labels read as clock time, rounded down', () => {
  assert.equal(clockLabel(0), '0:00');
  assert.equal(clockLabel(5.9), '0:05');
  assert.equal(clockLabel(75), '1:15');
});
