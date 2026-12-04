import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDaysYmd, buildStockRows, usageSince, type StockBox } from './stock/overview.ts';
import type { StockCount } from './stock/estimate.ts';

const box = (id: string, over: Partial<StockBox> = {}): StockBox => ({ id, name: id, isMulbong: false, isActive: true, bundleSize: null, ...over });
const count = (boxId: string, over: Partial<StockCount> = {}): StockCount => ({ boxId, date: '2026-12-01', at: '2026-12-01T10:00:00Z', quantity: 100, todayDeducted: true, voided: false, ...over });

test('날짜 더하기는 달 경계를 넘는다', () => {
  assert.equal(addDaysYmd('2026-12-05', -45), '2026-10-21');
  assert.equal(addDaysYmd('2026-12-31', 1), '2027-01-01');
});

test('사용량 읽기 시작일은 lookback과 가장 오래된 기준일 중 이른 날이다', () => {
  assert.equal(usageSince('2026-12-05', [], ['a']), '2026-10-21'); // 센 적 없으면 lookback
  assert.equal(usageSince('2026-12-05', [count('a', { date: '2026-12-01' })], ['a']), '2026-10-21');
  assert.equal(usageSince('2026-12-05', [count('a', { date: '2026-09-01' })], ['a']), '2026-09-01'); // 오래전에 센 기준은 그 날부터 읽는다
});

test('종류별로 추정 재고·소진 속도·재고 일수를 계산한다', () => {
  const rows = buildStockRows({
    boxes: [box('a'), box('b')],
    counts: [count('a', { quantity: 100 })],
    trades: [],
    usageByBox: { a: { '2026-12-02': 10, '2026-12-03': 10 }, b: { '2026-12-02': 4 } },
    businessDays: ['2026-12-02', '2026-12-03', '2026-12-05'], // 오늘(12/05)은 소진 속도에서 뺀다
    today: '2026-12-05',
  });
  const a = rows[0];
  assert.equal(a.estimate?.quantity, 80);
  assert.equal(a.burn?.perDay, 10); // 20장 ÷ 2영업일
  assert.equal(a.days, 8);
  const b = rows[1];
  assert.equal(b.count, null); // 아직 센 적 없음
  assert.equal(b.estimate, null);
  assert.equal(b.days, null);
  assert.equal(b.burn?.perDay, 2);
});

test('사용을 끈 박스는 재고나 사용 기록이 있을 때만 보인다', () => {
  const rows = buildStockRows({
    boxes: [box('on'), box('off1', { isActive: false }), box('off2', { isActive: false }), box('off3', { isActive: false })],
    counts: [count('off2')],
    trades: [],
    usageByBox: { off3: { '2026-12-02': 1 } },
    businessDays: ['2026-12-02'],
    today: '2026-12-05',
  });
  assert.deepEqual(rows.map((r) => r.box.id), ['on', 'off2', 'off3']);
});

test('입고는 추정 재고에, 미입고 발주는 도착 예정과 재고 일수에 반영한다', () => {
  const rows = buildStockRows({
    boxes: [box('a')],
    counts: [count('a', { quantity: 100, at: '2026-12-01T10:00:00Z' })],
    trades: [
      { id: 'o1', boxId: 'a', kind: 'order', at: '2026-12-02T09:00:00Z', quantity: 100, bundles: 2 },
      { id: 'r1', boxId: 'a', kind: 'receipt', at: '2026-12-03T09:00:00Z', quantity: 60, bundles: 1 },
      { id: 'o0', boxId: 'a', kind: 'receipt', at: '2026-11-30T09:00:00Z', quantity: 999, bundles: 9 }, // 센 시각보다 먼저 입력한 입고는 더하지 않는다
    ],
    usageByBox: { a: { '2026-12-02': 10, '2026-12-03': 10 } },
    businessDays: ['2026-12-02', '2026-12-03'],
    today: '2026-12-05',
  });
  assert.equal(rows[0].estimate?.quantity, 140); // 100 + 입고 60 − 사용 20
  assert.equal(rows[0].estimate?.received, 60);
  assert.equal(rows[0].incoming, 40); // 발주 100 중 60이 들어와 40이 남는다
  assert.equal(rows[0].days, 18); // (140 + 40) ÷ 하루 10장
});
