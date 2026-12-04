import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildStockAlert, leadDelayDays } from './stock/alert.ts';
import type { StockRow } from './stock/overview.ts';

const row = (name: string, over: Partial<StockRow> & { quantity?: number; negative?: boolean; isActive?: boolean } = {}): StockRow => {
  const { quantity = 100, negative = false, isActive = true, ...rest } = over;
  return {
    box: { id: name, name, isMulbong: false, isActive, bundleSize: 50 },
    count: { boxId: name, date: '2026-12-01', at: '2026-12-01T01:00:00Z', quantity, todayDeducted: true, voided: false },
    estimate: { quantity, deducted: 0, received: 0, negative },
    incoming: 0,
    burn: { perDay: 10, days: 14, short: false },
    days: quantity / 10,
    ...rest,
  };
};

test('토요일에 주문하면 월요일에 도착하므로 기준에 하루를 더한다', () => {
  assert.equal(leadDelayDays('2026-12-05'), 1); // 2026-12-05는 토요일
  assert.equal(leadDelayDays('2026-12-04'), 0); // 금요일
  assert.equal(leadDelayDays('2026-12-06'), 0); // 일요일(주문일 기준으로는 지연 없음)
});

test('재고 일수가 기준 이하인 종류를 적은 순으로 알린다', () => {
  const alert = buildStockAlert([row('a', { quantity: 15 }), row('b', { quantity: 50 }), row('c', { quantity: 5 })], 2, '2026-12-04');
  assert.equal(alert?.threshold, 2);
  assert.equal(alert?.delayed, false);
  assert.deepEqual(alert?.shortages.map((s) => s.boxName), ['c', 'a']); // c 0.5일치, a 1.5일치 순. b는 5일치라 알리지 않는다
});

test('기준 경계: 정확히 기준 일수는 알리고 넘으면 알리지 않는다', () => {
  assert.equal(buildStockAlert([row('a', { quantity: 20 })], 2, '2026-12-04')?.shortages.length, 1); // 2.0일치
  assert.equal(buildStockAlert([row('a', { quantity: 21 })], 2, '2026-12-04'), null); // 2.1일치
});

test('토요일은 기준이 하루 늘어난다', () => {
  const rows = [row('a', { quantity: 25 })]; // 2.5일치
  assert.equal(buildStockAlert(rows, 2, '2026-12-04'), null); // 금요일: 기준 2일
  const sat = buildStockAlert(rows, 2, '2026-12-05'); // 토요일: 기준 3일
  assert.equal(sat?.threshold, 3);
  assert.equal(sat?.delayed, true);
  assert.equal(sat?.shortages.length, 1);
});

test('도착 예정이 재고 일수에 들어 있으면 알리지 않는다', () => {
  // 재고 10장(1일치)이지만 발주해서 도착 예정이 반영되어 days가 5로 계산된 경우
  assert.equal(buildStockAlert([row('a', { quantity: 10, incoming: 40, days: 5 })], 2, '2026-12-04'), null);
});

test('센 적 없거나 소진 속도를 모르거나 사용을 끈 종류는 알리지 않는다', () => {
  const none: StockRow = { ...row('a'), count: null, estimate: null, days: null };
  const unknownRate = row('b', { days: null, burn: null });
  const off = row('c', { quantity: 1, isActive: false });
  assert.equal(buildStockAlert([none, unknownRate, off], 2, '2026-12-04'), null);
});

test('추정 재고가 음수이면 다시 세라고 알린다', () => {
  const alert = buildStockAlert([row('a', { quantity: -5, negative: true, days: 0 }), row('b', { quantity: 100 })], 2, '2026-12-04');
  assert.deepEqual(alert?.recount, ['a']);
  assert.equal(alert?.shortages.length, 0);
});
