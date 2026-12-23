import test from 'node:test';
import assert from 'node:assert/strict';
import { checkBoxNo, checkGrams, checkPieces, isUuid, MAX_PIECES, MAX_SAVE_GRAMS, recordsFromRows, shouldPersist, unprintedJobs, type WeighingRow } from './weighing/store.ts';

const AT = Date.parse('2026-12-18T09:30:00.000Z');
const row = (id: string, itemId: string | null, grams: number, boxNo: number, manual: boolean, printedAt: string | null = null, pieces: number | null = null, closes = false): WeighingRow => ({
  id,
  order_item_id: itemId,
  grams,
  box_no: boxNo,
  manual,
  pieces,
  fish_count: null,
  closes_line: closes,
  product_name: '활전갱이',
  customer_name: '시험횟집',
  created_at: '2026-12-18T09:30:00.000Z',
  label_printed_at: printedAt,
  edited_at: null,
});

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

test('every row becomes a record, also when its order was cancelled or deleted', () => {
  const rows: WeighingRow[] = [
    row('r1', 'a', 1870, 2, true),
    row('r3', null, 800, 1, false),
    row('r5', 'b', 3240, 0, true, null, 12, true),
  ];
  const names = { product: '활전갱이', customer: '시험횟집' };
  assert.deepEqual(recordsFromRows(rows), [
    { id: 'r1', itemId: 'a', ...names, grams: 1870, boxNo: 2, manual: true, pieces: null, fish: null, closes: false, at: AT, edited: false },
    { id: 'r3', itemId: '', ...names, grams: 800, boxNo: 1, manual: false, pieces: null, fish: null, closes: false, at: AT, edited: false },
    { id: 'r5', itemId: 'b', ...names, grams: 3240, boxNo: 0, manual: true, pieces: 12, fish: null, closes: true, at: AT, edited: false },
  ]);
});

test('only real weights (scale or typed) of today are saved', () => {
  assert.equal(shouldPersist(true, true), true);
  assert.equal(shouldPersist(true, false), false); // 가짜 저울 값
  assert.equal(shouldPersist(false, true), false); // 지난 날짜·표 없음 = 연습
  assert.equal(shouldPersist(false, false), false);
});

test('records whose label never went out can be printed again', () => {
  const rows = [
    row('p1', 'a', 1870, 1, true), // 안 나감
    row('p2', 'a', 900, 1, true, '2026-12-18T09:31:00.000Z'), // 나감
    row('p3', 'gone', 700, 1, true), // 주문 줄이 사라짐
    row('p4', null, 600, 1, true),
    row('p5', 'a', 3240, 0, true, null, 12), // 바구니째 기록은 라벨이 없다
  ];
  assert.deepEqual(unprintedJobs(rows, new Set(['a'])), [{ id: 'p1', product: '활전갱이', grams: 1870, measuredAt: Date.parse('2026-12-18T09:30:00.000Z') }]);
});

test('basket piece counts are whole numbers from 1 to the limit, or absent', () => {
  assert.equal(checkPieces(null), null);
  assert.equal(checkPieces(1), null);
  assert.equal(checkPieces(MAX_PIECES), null);
  assert.notEqual(checkPieces(0), null);
  assert.notEqual(checkPieces(MAX_PIECES + 1), null);
  assert.notEqual(checkPieces(2.5), null);
  assert.notEqual(checkPieces('12'), null);
});
