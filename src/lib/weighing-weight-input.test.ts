import assert from 'node:assert/strict';
import test from 'node:test';
import { gramsOf, isEnterable, looksTooLight, MAX_DIGITS, pressKey } from './weighing/weight-input.ts';

test('pressKey appends digits and ignores a leading zero', () => {
  assert.equal(pressKey('', '0'), '');
  assert.equal(pressKey('', '5'), '5');
  assert.equal(pressKey('5', '0'), '50');
  assert.equal(pressKey('125', '4'), '1254');
});

test('pressKey stops at the maximum digits', () => {
  let v = '';
  for (let i = 0; i < MAX_DIGITS + 3; i += 1) v = pressKey(v, '9');
  assert.equal(v, '9'.repeat(MAX_DIGITS));
  assert.equal(pressKey(v, '1'), v);
});

test('pressKey back removes one digit and clear removes all', () => {
  assert.equal(pressKey('1254', 'back'), '125');
  assert.equal(pressKey('', 'back'), '');
  assert.equal(pressKey('1254', 'clear'), '');
});

test('gramsOf, isEnterable and looksTooLight', () => {
  assert.equal(gramsOf(''), 0);
  assert.equal(gramsOf('0250'), 250);
  assert.equal(isEnterable(''), false);
  assert.equal(isEnterable('1'), true);
  assert.equal(looksTooLight('12'), true);
  assert.equal(looksTooLight('30'), false);
  assert.equal(looksTooLight(''), false);
});
