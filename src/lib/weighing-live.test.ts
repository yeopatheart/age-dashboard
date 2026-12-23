import test from 'node:test';
import assert from 'node:assert/strict';
import { diffLines, leftoversOf, reconcileRecords } from './weighing/live.ts';
import type { WeighLine } from './weighing/lines.ts';
import type { WeighRecord } from './weighing/session.ts';

const line = (itemId: string, quantity = 1, unit: WeighLine['unit'] = 'mi'): WeighLine => ({ itemId, dailyId: `d-${itemId}`, customer: itemId, product: '활전갱이', unit, quantity, boxes: [1], size: null });
const rec = (id: string, itemId: string, grams = 500): WeighRecord => ({ id, itemId, product: '활전갱이', customer: itemId, grams, boxNo: 1, manual: false, pieces: null, fish: null, closes: false, at: 0, edited: false });
const none = new Set<string>();

test('diffLines: 추가·취소·수량과 단위 변경을 가려낸다', () => {
  const d = diffLines([line('a', 3), line('b', 2), line('c', 1)], [line('a', 5), line('c', 1), line('d', 4)]);
  assert.deepEqual(d.added.map((l) => l.itemId), ['d']);
  assert.deepEqual(d.removed.map((l) => l.itemId), ['b']);
  assert.deepEqual(d.changed.map((c) => [c.before.quantity, c.after.quantity]), [[3, 5]]);
  assert.equal(diffLines([line('a', 2)], [line('a', 2, 'kg')]).changed.length, 1);
  assert.deepEqual(diffLines([line('a')], [line('a')]), { added: [], removed: [], changed: [] });
});

test('leftoversOf: 주문 줄이 없어진 기록만 남은 것이다', () => {
  assert.deepEqual(leftoversOf([rec('1', 'a'), rec('2', 'b'), rec('3', '')], [line('a')]).map((r) => r.id), ['2', '3']);
});

test('reconcileRecords: 다른 기기에서 담고, 고치고, 지운 것이 따라온다', () => {
  const next = reconcileRecords([rec('1', 'a'), rec('2', 'b')], [rec('1', 'c'), rec('3', 'a')], none, none);
  assert.deepEqual(next.map((r) => [r.id, r.itemId]), [['1', 'c'], ['3', 'a']]);
});

test('reconcileRecords: 저장 중이거나 방금 고친 기록은 옛 서버 값에 덮이지 않는다', () => {
  const next = reconcileRecords([rec('1', 'moved'), rec('2', 'b')], [rec('1', 'a')], new Set(['1', '2']), none);
  assert.deepEqual(next.map((r) => [r.id, r.itemId]), [['1', 'moved'], ['2', 'b']]);
});

test('reconcileRecords: 방금 지운 기록은 옛 서버 값으로 되살아나지 않는다', () => {
  assert.deepEqual(reconcileRecords([], [rec('1', 'a')], none, new Set(['1'])), []);
});
