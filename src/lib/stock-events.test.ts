import { test } from 'node:test';
import assert from 'node:assert/strict';
import { liveEvents, stockTimeText, type RawStockEvent } from './stock/events.ts';

const ev = (over: Partial<RawStockEvent>): RawStockEvent => ({
  id: 'e', kind: 'count', box_id: 'b1', box_name: '소', event_date: '2026-12-05', quantity: 10, today_deducted: true, bundles: null, bundle_size: null, target_id: null, created_at: '2026-12-05T01:00:00Z', created_by: 'u1', ...over,
});

test('무효 처리된 사건은 뺀다', () => {
  const rows = [
    ev({ id: 'c1', quantity: 100, created_at: '2026-12-01T01:00:00Z' }),
    ev({ id: 'c2', quantity: 5, created_at: '2026-12-02T01:00:00Z' }),
    ev({ id: 'v1', kind: 'void', target_id: 'c2', quantity: null, today_deducted: null, created_at: '2026-12-03T01:00:00Z' }),
  ];
  const { counts, live } = liveEvents(rows);
  assert.deepEqual(counts.map((c) => c.quantity), [100]); // 잘못 센 c2를 취소하면 이전 기준이 현재가 된다
  assert.deepEqual(live.map((l) => l.id), ['c1']);
});

test('발주·입고는 trade로, 전수조사는 count로 나눈다', () => {
  const rows = [
    ev({ id: 'o1', kind: 'order', quantity: 100, bundles: 2, bundle_size: 50, today_deducted: null }),
    ev({ id: 'r1', kind: 'receipt', quantity: 50, bundles: 1, bundle_size: 50, today_deducted: null, created_at: '2026-12-06T01:00:00Z' }),
    ev({ id: 'c1' }),
  ];
  const { counts, trades, live } = liveEvents(rows);
  assert.equal(counts.length, 1);
  assert.deepEqual(trades.map((t) => [t.id, t.kind, t.quantity, t.bundles]), [['o1', 'order', 100, 2], ['r1', 'receipt', 50, 1]]);
  assert.deepEqual(live.map((l) => l.id), ['r1', 'o1', 'c1']); // 최신순, 같은 시각이면 id 역순
});

test('모양이 틀린 행은 무시한다', () => {
  const rows = [ev({ id: 'x1', box_id: null }), ev({ id: 'x2', quantity: null }), ev({ id: 'x3', today_deducted: null }), ev({ id: 'x4', kind: 'order', bundles: null, quantity: 50 }), ev({ id: 'x5', kind: 'weird' })];
  const { counts, trades, live } = liveEvents(rows);
  assert.equal(counts.length + trades.length + live.length, 0);
});

test('최신순으로 정렬한다', () => {
  const rows = [ev({ id: 'a', created_at: '2026-12-01T01:00:00Z' }), ev({ id: 'b', created_at: '2026-12-03T01:00:00Z' }), ev({ id: 'c', created_at: '2026-12-02T01:00:00Z' })];
  assert.deepEqual(liveEvents(rows).live.map((l) => l.id), ['b', 'c', 'a']);
});

test('시각은 한국 시간으로 보인다', () => {
  assert.equal(stockTimeText('2026-12-05T01:32:00Z'), '12/05 10:32');
});
