import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boardWeightOf, type BoardItem } from './weighing/board.ts';
import type { WeighedPart } from './weighing/session.ts';

const item = (quantity: number, unit: string, over: Partial<BoardItem> = {}): BoardItem => ({ id: 'a', quantity, unit, unshippedQuantity: 0, changeStatus: 'none', ...over });
const mi = (grams: number, fish: number | null): WeighedPart => ({ itemId: 'a', grams, fish, pieces: null, closes: false });
const kg = (grams: number, pieces: number | null, closes = false): WeighedPart => ({ itemId: 'a', grams, fish: null, pieces, closes });

test('마리 수 주문: 다 재면 무게, 두 번 나눠 재면 따로, 세 번부터는 합계', () => {
  assert.deepEqual(boardWeightOf(item(9, '미'), [mi(2260, 9)]), { text: '2260', tone: 'ok' });
  assert.deepEqual(boardWeightOf(item(2, '마리'), [mi(2150, 1), mi(2340, 1)]), { text: '2150·2340', tone: 'ok' });
  assert.deepEqual(boardWeightOf(item(3, '미'), [mi(5800, 1), mi(5200, 1), mi(5000, 1)]), { text: '16000', tone: 'ok' });
  assert.deepEqual(boardWeightOf(item(9, '미'), [mi(2260, null)]), { text: '2260', tone: 'ok' }); // 마리 수를 적지 않던 옛 기록
});

test('다 재기 전에는 숫자를 쓰지 않는다. 물량이 모자라 줄인 줄은 줄인 만큼이면 끝이다', () => {
  assert.deepEqual(boardWeightOf(item(9, '미'), [mi(1500, 6)]), { text: '재는 중', tone: 'busy' });
  assert.deepEqual(boardWeightOf(item(9, '미'), [mi(1500, 6)], 6), { text: '1500', tone: 'ok' });
  assert.deepEqual(boardWeightOf(item(9, '미', { unshippedQuantity: 3 }), [mi(1500, 6)]), { text: '1500', tone: 'ok' });
  assert.deepEqual(boardWeightOf(item(4, 'kg'), [kg(1900, 7)]), { text: '재는 중', tone: 'busy' });
});

test('kg 주문: 들어간 마리 수. 한 마리씩 재면 건수가 마리 수다', () => {
  assert.deepEqual(boardWeightOf(item(4, 'kg'), [kg(4130, 15, true)]), { text: '15미', tone: 'ok' });
  assert.deepEqual(boardWeightOf(item(3, 'kg'), [kg(1500, null), kg(1600, null, true)]), { text: '2미', tone: 'ok' });
  assert.deepEqual(boardWeightOf(item(4, 'kg'), [kg(3000, 11, true)]), { text: '11미▼', tone: 'warn' });
  assert.deepEqual(boardWeightOf(item(4, 'kg'), [kg(5000, 18, true)]), { text: '18미▲', tone: 'warn' });
});

test('요구한 크기와 다르면 ▲▼', () => {
  const sized = (quantity: number) => item(quantity, '미', { sizeRange: { minG: 5000, maxG: 6000 } });
  assert.deepEqual(boardWeightOf(sized(1), [mi(6530, 1)]), { text: '6530▲', tone: 'warn' });
  assert.deepEqual(boardWeightOf(sized(1), [mi(4100, 1)]), { text: '4100▼', tone: 'warn' });
  assert.deepEqual(boardWeightOf(sized(2), [mi(5100, 1), mi(5900, 1)]), { text: '5100·5900', tone: 'ok' });
});

test('취소되거나 전부 미출고면 꺼낼 무게, 안 쟀거나 저울에 안 올리는 단위면 없음', () => {
  assert.deepEqual(boardWeightOf(item(1, '미', { changeStatus: 'cancelled' }), [mi(1840, 1)]), { text: '1840 꺼내기', tone: 'out' });
  assert.deepEqual(boardWeightOf(item(1, '미', { unshippedQuantity: 1 }), [mi(1840, 1)]), { text: '1840 꺼내기', tone: 'out' });
  assert.equal(boardWeightOf(item(9, '미'), []), null);
  assert.equal(boardWeightOf(item(9, '팩'), [mi(500, 9)]), null);
});
