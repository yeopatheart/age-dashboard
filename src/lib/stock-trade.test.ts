import { test } from 'node:test';
import assert from 'node:assert/strict';
import { incomingStock, receivedSince, suggestOrder, type StockTrade } from './stock/trade.ts';
import { buildStockOrderMessage } from './stock/order-message.ts';
import { estimateStock, type StockCount } from './stock/estimate.ts';

const trade = (id: string, kind: 'order' | 'receipt', at: string, quantity: number): StockTrade => ({ id, boxId: 'b1', kind, at, quantity, bundles: 1 });

test('도착 예정은 입고가 가장 오래된 발주부터 채운다', () => {
  assert.equal(incomingStock([trade('1', 'order', '2026-12-01T09:00', 100)]), 100);
  assert.equal(incomingStock([trade('1', 'order', '2026-12-01T09:00', 100), trade('2', 'receipt', '2026-12-02T09:00', 100)]), 0);
  assert.equal(
    incomingStock([trade('1', 'order', '2026-12-01T09:00', 100), trade('2', 'order', '2026-12-02T09:00', 50), trade('3', 'receipt', '2026-12-03T09:00', 120)]),
    30, // 첫 발주 100을 채우고 둘째 발주 50 중 20이 들어와 30이 남는다
  );
});

test('발주보다 많이 들어온 입고와 발주 전 입고는 이후 발주에 쓰이지 않는다', () => {
  assert.equal(incomingStock([trade('1', 'order', '2026-12-01T09:00', 50), trade('2', 'receipt', '2026-12-02T09:00', 80), trade('3', 'order', '2026-12-03T09:00', 100)]), 100);
  assert.equal(incomingStock([trade('1', 'receipt', '2026-12-01T09:00', 50), trade('2', 'order', '2026-12-02T09:00', 100)]), 100);
});

test('입력 순서와 상관없이 시각 순서로 계산한다', () => {
  const a = trade('1', 'order', '2026-12-01T09:00', 100);
  const b = trade('2', 'receipt', '2026-12-02T09:00', 40);
  assert.equal(incomingStock([b, a]), incomingStock([a, b]));
  assert.equal(incomingStock([a, b]), 60);
});

test('센 시각 이후에 입력한 입고만 재고에 더한다', () => {
  const trades = [trade('1', 'receipt', '2026-12-01T09:00', 30), trade('2', 'receipt', '2026-12-03T09:00', 70), trade('3', 'order', '2026-12-04T09:00', 999)];
  assert.equal(receivedSince(trades, '2026-12-02T00:00'), 70);
  assert.equal(receivedSince(trades, '2026-12-05T00:00'), 0);
});

test('입고가 추정 재고에 더해진다', () => {
  const count: StockCount = { boxId: 'b1', date: '2026-12-01', at: '2026-12-01T10:00:00Z', quantity: 100, todayDeducted: true, voided: false };
  const est = estimateStock(count, { '2026-12-02': 20 }, 50);
  assert.equal(est.quantity, 130); // 100 + 입고 50 − 사용 20
  assert.equal(est.received, 50);
  assert.equal(estimateStock(count, {}).received, 0);
});

test('발주 수량은 확보 일수에서 재고와 도착 예정을 빼고 묶음으로 올림한다', () => {
  // 하루 10장 × 5일 = 50장 필요, 재고 20 + 도착 예정 10 → 20장 부족, 묶음 50장 → 1묶음
  assert.deepEqual(suggestOrder({ stock: 20, incoming: 10, perDay: 10, targetDays: 5, extra: 0, bundleSize: 50 }), { needSheets: 20, bundles: 1, sheets: 50 });
  // 추가 수량 40장 → 60장 부족 → 2묶음
  assert.deepEqual(suggestOrder({ stock: 20, incoming: 10, perDay: 10, targetDays: 5, extra: 40, bundleSize: 50 }), { needSheets: 60, bundles: 2, sheets: 100 });
  // 충분하면 0
  assert.deepEqual(suggestOrder({ stock: 100, incoming: 0, perDay: 10, targetDays: 5, extra: 0, bundleSize: 50 }), { needSheets: 0, bundles: 0, sheets: 0 });
  // 정확히 나누어떨어지면 올림하지 않는다
  assert.equal(suggestOrder({ stock: 0, incoming: 0, perDay: 10, targetDays: 5, extra: 0, bundleSize: 50 })?.bundles, 1);
});

test('발주 수량: 묶음 장수를 모르면 null, 음수 재고는 0으로, 소진 속도를 모르면 추가 수량만', () => {
  assert.equal(suggestOrder({ stock: 20, incoming: 0, perDay: 10, targetDays: 5, extra: 0, bundleSize: null }), null);
  assert.equal(suggestOrder({ stock: -30, incoming: 0, perDay: 10, targetDays: 5, extra: 0, bundleSize: 50 })?.needSheets, 50);
  assert.deepEqual(suggestOrder({ stock: 10, incoming: 0, perDay: null, targetDays: 5, extra: 30, bundleSize: 50 }), { needSheets: 20, bundles: 1, sheets: 50 });
});

test('주문 글', () => {
  assert.equal(buildStockOrderMessage('통영아재수산', []), '');
  assert.equal(
    buildStockOrderMessage('통영아재수산', [{ boxName: '스티로폼 소', bundles: 3, bundleSize: 50 }, { boxName: '물봉박스 중', bundles: 2, bundleSize: 40 }]),
    '안녕하세요, 통영아재수산입니다.\n아래 박스 주문 부탁드립니다.\n\n- 스티로폼 소 3묶음 (150장)\n- 물봉박스 중 2묶음 (80장)\n\n감사합니다.',
  );
});
