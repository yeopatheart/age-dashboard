import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dimsText, historyTimeText, itemText, parseSnapshot, snapshotOfRecord, snapshotOfSubmission, summaryText } from './packing/history.ts';

const box = (name: string, items: { productName: string; unit: string; quantity: number }[] = []) => ({ name, dims: '40×30×20', isMulbong: false, items });

test('제출 구성은 박스 수를 넘는 합포장 번호를 뺀다', () => {
  const snap = snapshotOfSubmission({ boxes: [box('소'), box('중')], mergeGroups: [[1, 2], [3, 4]], itemsVerified: true });
  assert.deepEqual(snap.mergeGroups, [[1, 2]]);
  assert.equal(snap.boxes.length, 2);
});

test('저장된 박스 기록에서 만든 구성은 순서대로 박스·상품을 묶는다', () => {
  const boxes = [
    { id: 'b2', position: 1, box_name: '중', inner_width_cm: null, inner_depth_cm: null, inner_height_cm: null, is_mulbong_box: true },
    { id: 'b1', position: 0, box_name: '소', inner_width_cm: 40, inner_depth_cm: 30, inner_height_cm: 20, is_mulbong_box: false },
  ];
  const items = [
    { packing_box_id: 'b1', product_name: '농어', unit: '미', quantity: 3 },
    { packing_box_id: 'b2', product_name: '도미', unit: '팩', quantity: 2 },
  ];
  const snap = snapshotOfRecord(boxes, items, [[1, 2]], false);
  assert.deepEqual(snap.boxes.map((b) => b.name), ['소', '중']);
  assert.equal(snap.boxes[0].dims, '40×30×20');
  assert.equal(snap.boxes[1].dims, null);
  assert.equal(snap.boxes[1].isMulbong, true);
  assert.deepEqual(snap.boxes[0].items, [{ productName: '농어', unit: '미', quantity: 3 }]);
  assert.deepEqual(snap.mergeGroups, [[1, 2]]);
  assert.equal(snap.itemsVerified, false);
});

test('읽은 jsonb는 모양이 맞을 때만 받아들인다', () => {
  const ok = { boxes: [box('소', [{ productName: '농어', unit: '미', quantity: 3 }])], mergeGroups: [[1, 2]], itemsVerified: true };
  const parsed = parseSnapshot(ok);
  assert.ok(parsed);
  assert.deepEqual(parsed.mergeGroups, []); // 박스가 1개라 [[1, 2]]는 버려진다
  assert.equal(parseSnapshot(null), null);
  assert.equal(parseSnapshot({ boxes: 'x' }), null);
  assert.equal(parseSnapshot({ boxes: [{ name: 1, items: [] }] }), null);
  assert.equal(parseSnapshot({ boxes: [box('소', [{ productName: '농어', unit: '미', quantity: Number.NaN }])] }), null);
  assert.equal(parseSnapshot({ boxes: [] })?.itemsVerified, null);
});

test('요약 문장', () => {
  const two = snapshotOfSubmission({ boxes: [box('소'), box('중'), box('대')], mergeGroups: [[1, 2]], itemsVerified: true });
  assert.equal(summaryText('submit', two), '박스 3개 · 합포장 1·2번');
  const none = snapshotOfSubmission({ boxes: [box('소')], mergeGroups: [], itemsVerified: true });
  assert.equal(summaryText('submit', none), '박스 1개');
  assert.equal(summaryText('delete', two), '박스 기록 삭제 (박스 3개였음)');
});

test('상품·치수·시각 글자', () => {
  assert.equal(itemText({ productName: '농어', unit: '미', quantity: 3 }), '농어 3미');
  assert.equal(itemText({ productName: '새우', unit: 'kg', quantity: 2.5 }), '새우 2.5kg');
  assert.equal(dimsText(null, null, null), null);
  assert.equal(dimsText(40, null, 20), '40×?×20');
  assert.equal(historyTimeText('2026-12-05T01:32:00Z'), '12/05 10:32'); // 한국 시간(UTC+9)
});
