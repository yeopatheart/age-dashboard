import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arrangeRows, defaultTodayDeducted, stockStatus, summarize } from './stock/status.ts';
import type { StockRow } from './stock/overview.ts';

const row = (name: string, o: { days?: number | null; quantity?: number; negative?: boolean; counted?: boolean } = {}): StockRow => {
  const { days = 10, quantity = 100, negative = false, counted = true } = o;
  return {
    box: { id: name, name, isMulbong: false, isActive: true, bundleSize: 50 },
    count: counted ? { boxId: name, date: '2026-12-01', at: '2026-12-01T01:00:00Z', quantity, todayDeducted: true, voided: false } : null,
    estimate: counted ? { quantity, deducted: 0, received: 0, negative } : null,
    incoming: 0,
    burn: days === null ? null : { perDay: 10, days: 14, short: false },
    days: counted ? days : null,
  };
};
const FRI = '2026-12-04';
const SAT = '2026-12-05';

test('상태: 기준 이하는 발주 필요, 1일 이내로 위는 곧 부족, 그 위는 충분', () => {
  assert.equal(stockStatus(row('a', { days: 2 }), 2, 5, FRI).level, 'order'); // 기준 2일 이하
  assert.equal(stockStatus(row('a', { days: 2.5 }), 2, 5, FRI).level, 'soon');
  assert.equal(stockStatus(row('a', { days: 3 }), 2, 5, FRI).level, 'soon'); // 경계: 기준+1
  assert.equal(stockStatus(row('a', { days: 3.1 }), 2, 5, FRI).level, 'ok');
});

test('토요일은 기준이 하루 늘어난다', () => {
  assert.equal(stockStatus(row('a', { days: 3 }), 2, 5, SAT).level, 'order');
  assert.equal(stockStatus(row('a', { days: 4 }), 2, 5, SAT).level, 'soon');
});

test('센 적 없음·계산 불가·다시 세기', () => {
  assert.equal(stockStatus(row('a', { counted: false }), 2, 5, FRI).level, 'uncounted');
  assert.equal(stockStatus(row('a', { days: null }), 2, 5, FRI).level, 'unknown');
  assert.equal(stockStatus(row('a', { negative: true, quantity: -3 }), 2, 5, FRI).level, 'recount');
});

test('막대는 확보 일수 대비 비율이고 1을 넘지 않는다', () => {
  assert.equal(stockStatus(row('a', { days: 2.5 }), 2, 5, FRI).fill, 0.5);
  assert.equal(stockStatus(row('a', { days: 20 }), 2, 5, FRI).fill, 1);
});

test('급한 순서로 정렬하고 센 적 없는 박스는 따로 뺀다', () => {
  const { shown, uncounted, firstTime } = arrangeRows(
    [row('충분', { days: 16 }), row('발주B', { days: 1.7 }), row('곧', { days: 2.4 }), row('미정', { days: null }), row('다시', { negative: true, quantity: -1 }), row('발주A', { days: 0.5 }), row('새것', { counted: false })],
    2, 5, FRI,
  );
  assert.deepEqual(shown.map((s) => s.row.box.name), ['다시', '발주A', '발주B', '곧', '충분', '미정']);
  assert.deepEqual(uncounted.map((s) => s.row.box.name), ['새것']);
  assert.equal(firstTime, false);
});

test('아무것도 센 적 없으면 첫 사용이다', () => {
  const r = arrangeRows([row('a', { counted: false }), row('b', { counted: false })], 2, 5, FRI);
  assert.equal(r.firstTime, true);
  assert.equal(r.shown.length, 0);
  assert.equal(arrangeRows([], 2, 5, FRI).firstTime, false);
});

test('요약은 단계별로 모은다', () => {
  const { shown } = arrangeRows([row('a', { days: 1 }), row('b', { days: 2.5 }), row('c', { days: 9 }), row('d', { negative: true, quantity: -2 })], 2, 5, FRI);
  const s = summarize(shown);
  assert.deepEqual([s.recount.length, s.order.length, s.soon.length], [1, 1, 1]);
});

test('다시 세기 기본값: 한국 시간 14시 전이면 아침, 이후면 저녁', () => {
  assert.equal(defaultTodayDeducted(new Date('2026-12-05T00:30:00Z')), false); // 한국 09:30
  assert.equal(defaultTodayDeducted(new Date('2026-12-05T04:59:00Z')), false); // 한국 13:59
  assert.equal(defaultTodayDeducted(new Date('2026-12-05T05:00:00Z')), true); // 한국 14:00
  assert.equal(defaultTodayDeducted(new Date('2026-12-05T11:00:00Z')), true); // 한국 20:00
});
