import test from 'node:test';
import assert from 'node:assert/strict';
import { checkBoxNo, checkGrams, isUuid, MAX_SAVE_GRAMS, recordsFromRows, shouldPersist, type WeighingRow } from './weighing/store.ts';

test('grams must be a whole number from 1 to the pad limit', () => {
  assert.equal(checkGrams(1), null);
  assert.equal(checkGrams(MAX_SAVE_GRAMS), null);
  assert.notEqual(checkGrams(0), null);
  assert.notEqual(checkGrams(MAX_SAVE_GRAMS + 1), null);
  assert.notEqual(checkGrams(1500.5), null);
  assert.notEqual(checkGrams('1500'), null);
  assert.notEqual(checkGrams(Number.NaN), null);
});

test('box number is a whole number from 0 to 999', () => {
  assert.equal(checkBoxNo(0), null);
  assert.equal(checkBoxNo(999), null);
  assert.notEqual(checkBoxNo(-1), null);
  assert.notEqual(checkBoxNo(1000), null);
  assert.notEqual(checkBoxNo(1.5), null);
});

test('uuid check accepts only well-formed ids', () => {
  assert.equal(isUuid('3f2b8c1e-5a4d-4f6e-9b7a-0c1d2e3f4a5b'), true);
  assert.equal(isUuid('3F2B8C1E-5A4D-4F6E-9B7A-0C1D2E3F4A5B'), true);
  assert.equal(isUuid('not-a-uuid'), false);
  assert.equal(isUuid(''), false);
  assert.equal(isUuid(12), false);
});

test('rows become records and rows of unknown items are dropped', () => {
  const rows: WeighingRow[] = [
    { id: 'r1', order_item_id: 'a', grams: 1870, box_no: 2, manual: true },
    { id: 'r2', order_item_id: 'gone', grams: 900, box_no: 1, manual: true },
    { id: 'r3', order_item_id: null, grams: 800, box_no: 1, manual: false },
    { id: 'r4', order_item_id: 'b', grams: 500, box_no: 0, manual: false },
  ];
  assert.deepEqual(recordsFromRows(rows, new Set(['a', 'b'])), [
    { id: 'r1', itemId: 'a', grams: 1870, boxNo: 2, manual: true },
    { id: 'r4', itemId: 'b', grams: 500, boxNo: 0, manual: false },
  ]);
});

test('only manual weights of today are saved', () => {
  assert.equal(shouldPersist(true, true), true);
  assert.equal(shouldPersist(true, false), false); // 가짜 저울 값
  assert.equal(shouldPersist(false, true), false); // 지난 날짜·표 없음 = 연습
  assert.equal(shouldPersist(false, false), false);
});
