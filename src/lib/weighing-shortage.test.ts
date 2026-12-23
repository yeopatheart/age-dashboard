import test from 'node:test';
import assert from 'node:assert/strict';
import { allocate, applyShortages, needMore, shortagesFrom } from './weighing/shortage.ts';
import { isLineDone, type WeighRecord } from './weighing/session.ts';
import type { WeighLine } from './weighing/lines.ts';

const mi = (itemId: string, quantity: number): WeighLine => ({ itemId, dailyId: itemId, customer: itemId, product: '활전갱이', unit: 'mi', quantity, boxes: [1], size: null });
const kg = (itemId: string, quantity: number): WeighLine => ({ ...mi(itemId, quantity), unit: 'kg' });
const rec = (itemId: string, grams: number, fish: number | null = null): WeighRecord => ({ id: `r-${itemId}`, itemId, product: '활전갱이', customer: itemId, grams, boxNo: 1, manual: false, pieces: null, fish, closes: false, at: 0, edited: false });

test('고른 순서대로 채우고 마지막은 남는 만큼, 나머지는 못 준다', () => {
  const lines = [kg('a', 3), kg('b', 2), kg('c', 1)];
  const { given, rest } = allocate(lines, [], 4000, ['b', 'a']);
  assert.deepEqual([...given], [['b', 2000], ['a', 2000]]);
  assert.equal(rest, 0);
  assert.deepEqual(shortagesFrom(lines, [], given), { a: 2000, c: 0 }); // b는 전부 받으니 저장하지 않는다
});

test('이미 잰 만큼은 빼고 나누며, 더 못 줘도 잰 것은 그 고객 몫이다', () => {
  const lines = [kg('a', 3), mi('m', 5)];
  const records = [rec('a', 1200), rec('m', 900, 2)];
  assert.equal(needMore(lines[0], records), 1800);
  assert.equal(needMore(lines[1], records), 3);
  assert.deepEqual(shortagesFrom(lines, records, new Map()), { a: 1200, m: 2 });
});

test('줄인 줄은 줄인 양만 담으면 끝나고, 못 주는 줄은 끝난 줄이 된다', () => {
  const { lines, cut } = applyShortages([kg('a', 3), kg('c', 1), mi('m', 5)], { a: 2000, c: 0, m: 2 });
  assert.deepEqual(lines.map((l) => [l.itemId, l.quantity, l.ordered]), [['a', 2, 3], ['c', 0, 1], ['m', 2, 5]]);
  assert.deepEqual(cut.map((c) => [c.line.itemId, c.line.quantity, c.allowed]), [['a', 3, 2000], ['c', 1, 0], ['m', 5, 2]]);
  assert.equal(isLineDone(lines[1], []), true);
  assert.equal(isLineDone({ ...mi('z', 0), ordered: 3 }, []), true);
  assert.equal(isLineDone(lines[0], [rec('a', 1900)]), false);
  assert.equal(isLineDone(lines[0], [rec('a', 2040)]), true);
  assert.equal(isLineDone(kg('a', 2), [rec('a', 2040)]), false); // 줄이지 않은 무게 주문은 사람이 끝낸다
});

test('주문이 줄어 더는 모자라지 않으면 원래대로 보인다', () => {
  assert.deepEqual(applyShortages([kg('a', 2)], { a: 2000 }), { lines: [kg('a', 2)], cut: [] });
});

test('이미 줄인 줄을 다시 나눠 전부 줄 수 있게 되면 저장할 것이 없다', () => {
  const { lines } = applyShortages([kg('a', 3)], { a: 1000 });
  assert.deepEqual(shortagesFrom(lines, [], new Map([['a', 1000]])), { a: 1000 });
});
