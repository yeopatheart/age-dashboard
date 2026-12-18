import test from 'node:test';
import assert from 'node:assert/strict';
import { boxOrdinalsByItem, mulbongBoxesLast } from './weighing/boxes.ts';

test('boxOrdinalsByItem numbers boxes from 1 and lists every box of a line', () => {
  const map = boxOrdinalsByItem([{ itemIds: ['a', 'b'] }, { itemIds: ['b'] }, { itemIds: ['c', 'c'] }]);
  assert.deepEqual(map.get('a'), [1]);
  assert.deepEqual(map.get('b'), [1, 2]);
  assert.deepEqual(map.get('c'), [3]);
  assert.equal(map.get('z'), undefined);
});

test('mulbongBoxesLast moves water boxes to the end keeping order', () => {
  const boxes = [{ n: 1, m: true }, { n: 2, m: false }, { n: 3, m: true }, { n: 4, m: false }];
  assert.deepEqual(mulbongBoxesLast(boxes, (b) => b.m).map((b) => b.n), [2, 4, 1, 3]);
});
