import assert from 'node:assert/strict';
import test from 'node:test';

import { rowTime } from '../src/myEvents.ts';

const now = new Date(2026, 10, 15, 12, 0);
const time = (d) => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

test('an event today shows only its time', () => {
  const at = new Date(2026, 10, 15, 19, 0);
  assert.equal(rowTime(at, now), time(at));
});

test('an event within a week either way leads with the weekday', () => {
  const ahead = new Date(2026, 10, 17, 19, 0);
  const behind = new Date(2026, 10, 10, 19, 0);
  assert.equal(rowTime(ahead, now), `${ahead.toLocaleDateString([], { weekday: 'short' })} ${time(ahead)}`);
  assert.equal(rowTime(behind, now), `${behind.toLocaleDateString([], { weekday: 'short' })} ${time(behind)}`);
});

test('an event a week or more away shows just the date', () => {
  const old = new Date(2026, 10, 1, 19, 0);
  assert.equal(rowTime(old, now), old.toLocaleDateString([], { month: 'short', day: 'numeric' }));
});
