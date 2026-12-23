import test from 'node:test';
import assert from 'node:assert/strict';
import { groupTiles, orderTiles, paginate, weighUnitOf, type WeighLine, type WeighUnit } from './weighing/lines.ts';

let seq = 0;
function line(product: string, unit: WeighUnit, dailyId: string, quantity = 1): WeighLine {
  seq += 1;
  return { itemId: `i${seq}`, dailyId, customer: dailyId, product, unit, quantity, boxes: [1], size: null };
}

test('weighUnitOf accepts 미 and kg in every spelling the order list allows', () => {
  assert.equal(weighUnitOf('마리'), 'mi');
  assert.equal(weighUnitOf('KG'), 'kg');
  assert.equal(weighUnitOf('미'), 'mi');
  assert.equal(weighUnitOf(' kg '), 'kg');
  assert.equal(weighUnitOf('키로'), 'kg');
  assert.equal(weighUnitOf('팩'), null);
  assert.equal(weighUnitOf('개'), null);
});

test('groupTiles keeps one tile per product name, whatever the unit', () => {
  const tiles = groupTiles([line('활전갱이', 'mi', 'a'), line(' 활전갱이 ', 'mi', 'b'), line('활전갱이', 'kg', 'c'), line('대삼치', 'kg', 'a')]);
  assert.deepEqual(tiles.map((t) => [t.key, t.lines.length]), [['활전갱이', 3], ['대삼치', 1]]);
});

test('orderTiles: open products first, more customers first, then by name', () => {
  const tiles = groupTiles([
    line('활전갱이', 'mi', 'a'), line('활전갱이', 'mi', 'b'), line('활전갱이', 'kg', 'a'), line('활전갱이', 'kg', 'c'), // 고객 3곳(a는 한 번만 센다)
    line('대삼치', 'mi', 'a'), line('대삼치', 'mi', 'b'), line('대삼치', 'mi', 'c'), line('대삼치', 'mi', 'd'),
    line('참쥐치', 'kg', 'a'), line('가자미', 'mi', 'a'),
  ]);
  assert.deepEqual(orderTiles(tiles, () => false).map((t) => t.name), ['대삼치', '활전갱이', '가자미', '참쥐치']);
  assert.deepEqual(orderTiles(tiles, (t) => t.name === '대삼치' || t.name === '가자미').map((t) => t.name), ['활전갱이', '참쥐치', '대삼치', '가자미']);
});

test('paginate splits into pages and rejects a bad size', () => {
  const pages = paginate(Array.from({ length: 49 }, (_, i) => i), 24);
  assert.deepEqual(pages.map((p) => p.length), [24, 24, 1]);
  assert.deepEqual(paginate([], 24), []);
  assert.throws(() => paginate([1], 0));
});
