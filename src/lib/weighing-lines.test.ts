import test from 'node:test';
import assert from 'node:assert/strict';
import { groupTiles, orderTiles, paginate, tileKey, weighUnitOf, type WeighLine, type WeighUnit } from './weighing/lines.ts';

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

test('groupTiles splits the same product by unit and trims names', () => {
  const tiles = groupTiles([line('활전갱이', 'mi', 'a'), line(' 활전갱이 ', 'mi', 'b'), line('활전갱이', 'kg', 'c')]);
  assert.equal(tiles.length, 2);
  const mi = tiles.find((t) => t.key === tileKey('활전갱이', 'mi'));
  assert.equal(mi?.lines.length, 2);
});

test('orderTiles sorts by customer count and keeps units of one product together', () => {
  const tiles = groupTiles([
    // 활전갱이: 미 2곳 + kg 2곳(고객 a는 둘 다 주문) → 고객 3곳
    line('활전갱이', 'mi', 'a'), line('활전갱이', 'mi', 'b'), line('활전갱이', 'kg', 'a'), line('활전갱이', 'kg', 'c'),
    // 대삼치: 4곳, 참쥐치: 2곳
    line('대삼치', 'mi', 'a'), line('대삼치', 'mi', 'b'), line('대삼치', 'mi', 'c'), line('대삼치', 'mi', 'd'),
    line('참쥐치', 'kg', 'a'), line('참쥐치', 'kg', 'b'),
  ]);
  const order = orderTiles(tiles, () => false).map((t) => t.key);
  assert.deepEqual(order, [
    tileKey('대삼치', 'mi'),
    tileKey('활전갱이', 'mi'), // 활전갱이 묶음(3곳)이 참쥐치(2곳)보다 앞, 묶음 안에서는 줄 수 같으면 미가 먼저
    tileKey('활전갱이', 'kg'),
    tileKey('참쥐치', 'kg'),
  ]);
});

test('orderTiles puts finished groups last and breaks ties by name', () => {
  const tiles = groupTiles([line('다', 'mi', 'a'), line('가', 'mi', 'a'), line('나', 'mi', 'a'), line('나', 'mi', 'b')]);
  const done = new Set([tileKey('나', 'mi')]);
  const order = orderTiles(tiles, (t) => done.has(t.key)).map((t) => t.name);
  assert.deepEqual(order, ['가', '다', '나']);
});

test('a group is finished only when every unit tile of it is finished', () => {
  const tiles = groupTiles([line('활전갱이', 'mi', 'a'), line('활전갱이', 'mi', 'b'), line('활전갱이', 'kg', 'a'), line('가자미', 'mi', 'a')]);
  const done = new Set([tileKey('활전갱이', 'mi')]); // kg는 아직 남음 → 묶음은 안 끝남
  const order = orderTiles(tiles, (t) => done.has(t.key)).map((t) => t.key);
  assert.equal(order[0], tileKey('활전갱이', 'mi'));
  assert.equal(order.at(-1), tileKey('가자미', 'mi'));
});

test('paginate splits into pages and rejects a bad size', () => {
  const pages = paginate(Array.from({ length: 49 }, (_, i) => i), 24);
  assert.deepEqual(pages.map((p) => p.length), [24, 24, 1]);
  assert.deepEqual(paginate([], 24), []);
  assert.throws(() => paginate([1], 0));
});
