import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fixLabels, groupByCard, isStallFix, isStallLight, lightLabel, parseBatchItems, remainingItems, STALL_FIXES, STALL_LIGHTS, summarizeStalls, type BatchItem, type BatchRow } from './labels/batch.ts';

const item = (card: string, seq: number): BatchItem => ({ daily_business_id: card, seq, business: `업체${card}`, terminal: '강남' });
const items = [item('a', 1), item('a', 2), item('b', 1), item('c', 1), item('c', 2), item('c', 3)];

test('이어서 출력은 마지막으로 나온 라벨 다음부터 보낸 순서 그대로다', () => {
  assert.deepEqual(remainingItems(items, 4), [item('c', 2), item('c', 3)]);
  assert.deepEqual(remainingItems(items, 0), items);
});

test('다 나왔거나 장수가 맞지 않으면 이어서 뽑을 것이 없다', () => {
  for (const n of [6, 7, -1, 1.5, NaN]) assert.equal(remainingItems(items, n), null);
});

test('업체 중간에서 멈추면 그 업체의 남은 박스만 묶인다', () => {
  assert.deepEqual(groupByCard(remainingItems(items, 1)!), [
    { dailyBusinessId: 'a', business: '업체a', seqs: [2] },
    { dailyBusinessId: 'b', business: '업체b', seqs: [1] },
    { dailyBusinessId: 'c', business: '업체c', seqs: [1, 2, 3] },
  ]);
});

test('저장된 목록이 깨져 있으면 읽을 수 있는 줄만 쓴다', () => {
  assert.deepEqual(parseBatchItems(null), []);
  assert.deepEqual(parseBatchItems([item('a', 1), null, 3, { seq: 1 }]), [item('a', 1)]);
});

test('불빛·조치 값은 마이그레이션 0091의 허용 값과 같다', () => {
  const sql = readFileSync(new URL('../../supabase/migrations/0091_label_print_batches.sql', import.meta.url), 'utf8');
  const quoted = (s: string) => [...s.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
  assert.deepEqual(quoted(/stall_light in \(([^)]*)\)/.exec(sql)![1]), STALL_LIGHTS.map((l) => l.key));
  assert.deepEqual(quoted(/stall_fixes <@ array\[([^\]]*)\]/.exec(sql)![1]), STALL_FIXES.map((f) => f.key));
  assert.ok(isStallLight('red_blink') && !isStallLight('green') && isStallFix('queue') && !isStallFix('x'));
});

const row = (over: Partial<BatchRow> & { id: string }): BatchRow => ({ order_date: '2026-12-24', kind: 'new', label_count: 71, resumed_from: null, stalled_after: null, stall_light: null, stall_fixes: null, created_at: '2026-12-23T19:57:00Z', ...over });

test('멈춤 기록: 이어서 출력도 또 멈추면 멈춤 두 번이고, 일괄 출력 횟수는 한 번이다', () => {
  const { batches, stalls } = summarizeStalls([
    row({ id: '1' }),
    row({ id: '2', kind: 'resume', label_count: 23, resumed_from: '1', stalled_after: 48, stall_light: 'red_blink', stall_fixes: ['queue'], created_at: '2026-12-23T20:00:00Z' }),
    row({ id: '3', kind: 'resume', label_count: 13, resumed_from: '2', stalled_after: 10, created_at: '2026-12-23T20:05:00Z' }),
  ]);
  assert.equal(batches, 1);
  assert.deepEqual(stalls.map((s) => [s.id, s.sentCount, s.stalledAfter, s.light]), [['3', 23, 10, null], ['2', 71, 48, 'red_blink']]);
});

test('기록하지 않은 불빛·조치는 "기록 없음"으로 보인다', () => {
  assert.equal(lightLabel(null), '기록 없음');
  assert.equal(fixLabels([]), '기록 없음');
  assert.equal(fixLabels(['power', 'queue']), '컴퓨터에서 인쇄 이력 삭제, 프린터 껐다 켬');
});
