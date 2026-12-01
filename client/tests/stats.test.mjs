import assert from 'node:assert/strict';
import test from 'node:test';

import { formatTurnout } from '../src/stats.ts';

test('turnout of ten or more rounds to a whole number, as in the Figma tile', () => {
  assert.equal(formatTurnout(14.7), '15');
  assert.equal(formatTurnout(10), '10');
});

test('turnout under ten keeps one decimal and drops a trailing zero', () => {
  assert.equal(formatTurnout(2.5), '2.5');
  assert.equal(formatTurnout(2), '2');
  assert.equal(formatTurnout(0), '0');
});
