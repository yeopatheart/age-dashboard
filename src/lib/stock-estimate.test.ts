import { test } from 'node:test';
import assert from 'node:assert/strict';
import { burnRate, estimateStock, latestCount, recentBusinessDays, stockDays, type StockCount } from './stock/estimate.ts';

const count = (over: Partial<StockCount> = {}): StockCount => ({ boxId: 'b1', date: '2026-12-01', at: '2026-12-01T10:00:00Z', quantity: 100, todayDeducted: true, voided: false, ...over });

test('현재 기준은 무효가 아닌 가장 나중 입력이다', () => {
  const counts = [count({ at: '2026-12-01T10:00:00Z', quantity: 100 }), count({ at: '2026-12-02T10:00:00Z', quantity: 80 }), count({ at: '2026-12-03T10:00:00Z', quantity: 5, voided: true }), count({ boxId: 'b2', quantity: 7 })];
  assert.equal(latestCount(counts, 'b1')?.quantity, 80);
  assert.equal(latestCount(counts, 'b2')?.quantity, 7);
  assert.equal(latestCount(counts, 'b3'), null);
});

test('마감 후에 셌으면 센 날 다음 날 제출분부터 뺀다', () => {
  const est = estimateStock(count({ todayDeducted: true }), { '2026-12-01': 10, '2026-12-02': 20, '2026-12-03': 5 });
  assert.equal(est.deducted, 25);
  assert.equal(est.quantity, 75);
  assert.equal(est.negative, false);
});

test('아침에 셌으면 센 날 제출분도 뺀다', () => {
  const est = estimateStock(count({ todayDeducted: false }), { '2026-11-30': 99, '2026-12-01': 10, '2026-12-02': 20 });
  assert.equal(est.deducted, 30); // 센 날 이전(11/30)은 빼지 않는다
  assert.equal(est.quantity, 70);
});

test('추정이 음수가 되면 그대로 두고 알린다', () => {
  const est = estimateStock(count({ quantity: 10 }), { '2026-12-02': 25 });
  assert.equal(est.quantity, -15);
  assert.equal(est.negative, true);
});

test('같은 사용량으로 다시 계산해도 값이 같다(재제출·삭제에 이중 차감이 없다)', () => {
  const usage = { '2026-12-02': 20 };
  assert.deepEqual(estimateStock(count(), usage), estimateStock(count(), usage));
  assert.equal(estimateStock(count(), {}).quantity, 100); // 삭제해서 사용량이 사라지면 재고가 되살아난다
});

test('최근 영업일은 기준일 이전의 가장 최근 window일이다', () => {
  const days = ['2026-12-01', '2026-12-02', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05'];
  assert.deepEqual(recentBusinessDays(days, '2026-12-05', 3), ['2026-12-04', '2026-12-03', '2026-12-02']);
  assert.deepEqual(recentBusinessDays(days, '2026-12-01'), []);
});

test('소진 속도는 영업일 평균이고 영업일이 적으면 데이터 부족으로 표시한다', () => {
  const usage = { '2026-12-02': 10, '2026-12-03': 20 };
  const rate = burnRate(usage, ['2026-12-02', '2026-12-03', '2026-12-04'], 14);
  assert.equal(rate?.perDay, 10); // 30장 ÷ 3영업일(사용 0인 날 포함)
  assert.equal(rate?.days, 3);
  assert.equal(rate?.short, true);
  assert.equal(burnRate(usage, [], 14), null);
  const full = burnRate({}, Array.from({ length: 14 }, (_, i) => `2026-11-${String(i + 1).padStart(2, '0')}`), 14);
  assert.equal(full?.short, false);
});

test('재고 일수', () => {
  const rate = { perDay: 10, days: 14, short: false };
  assert.equal(stockDays(50, 0, rate), 5);
  assert.equal(stockDays(50, 30, rate), 8); // 도착 예정을 더한다
  assert.equal(stockDays(-3, 0, rate), 0);
  assert.equal(stockDays(50, 0, null), null);
  assert.equal(stockDays(50, 0, { perDay: 0, days: 14, short: false }), null);
});
