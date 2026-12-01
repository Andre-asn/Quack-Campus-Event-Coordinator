import assert from 'node:assert/strict';
import test from 'node:test';

import { formatTurnout, turnoutBars, turnoutSummary } from '../src/stats.ts';

// Noon on 15 Nov 2026 in New York.
const now = new Date('2026-11-15T17:00:00Z');

test('the chart always has six months, oldest first, ending on the current campus month', () => {
  const bars = turnoutBars([], now);
  assert.deepEqual(bars.map((bar) => bar.month), ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11']);
  assert.deepEqual(bars.map((bar) => bar.current), [false, false, false, false, false, true]);
});

test('months missing from the series are empty, not dropped', () => {
  const bars = turnoutBars([{ month: '2026-07', averageTurnout: 2.5 }, { month: '2026-11', averageTurnout: 12 }], now);
  assert.deepEqual(bars.map((bar) => bar.value), [null, 2.5, null, null, null, 12]);
});

test('the current campus month comes from New York time, not the device clock', () => {
  // 03:00 UTC on 1 Dec is still 30 Nov on campus.
  const bars = turnoutBars([], new Date('2026-12-01T03:00:00Z'));
  assert.equal(bars[5].month, '2026-11');
});

test('the text alternative reads every month, naming empty ones and the current one', () => {
  const summary = turnoutSummary(turnoutBars([{ month: '2026-11', averageTurnout: 4 }], now));
  assert.match(summary, /no events/);
  assert.match(summary, /this month: 4 per event\.$/);
  assert.equal(summary.split('. ').length, 7);
});

test('turnout of ten or more rounds to a whole number, as in the Figma tile', () => {
  assert.equal(formatTurnout(14.7), '15');
  assert.equal(formatTurnout(10), '10');
});

test('turnout under ten keeps one decimal and drops a trailing zero', () => {
  assert.equal(formatTurnout(2.5), '2.5');
  assert.equal(formatTurnout(2), '2');
  assert.equal(formatTurnout(0), '0');
});
