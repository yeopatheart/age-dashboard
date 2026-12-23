import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveSalesEdit } from './settlement/sales-edit.ts';
import { billedOrder, sumWeighings, weighedNote, weighedOf, weighedOrderCell, type Weighed } from './settlement/weighed.ts';

const mi = (quantity: number, secondaryWeightKg: number | null = null) => ({ quantity, unit: '미', secondaryWeightKg });
const row = (weighed: Weighed | null, quantity: number, unit: string, order: [number, string]) => ({ weighed, quantity, unit, original: { quantity: order[0], unit: order[1] } });

test('sumWeighings: 줄마다 무게와 마리 수를 더하고, 마리 수를 모르는 기록이 섞이면 null', () => {
  const sums = sumWeighings([
    { order_item_id: 'a', grams: 1200, fish_count: 5 },
    { order_item_id: 'a', grams: 1060, fish_count: 4 },
    { order_item_id: 'b', grams: 500, fish_count: 1 },
    { order_item_id: 'b', grams: 500, fish_count: null },
    { order_item_id: null, grams: 900, fish_count: 1 },
  ]);
  assert.deepEqual([...sums], [['a', { grams: 2260, fish: 9 }], ['b', { grams: 1000, fish: null }]]);
});

test('weighedOf: 마리 수 주문은 출고한 마리를 모두 쟀을 때만 무게로 청구한다', () => {
  assert.deepEqual(weighedOf(mi(9), { grams: 2260, fish: 9 }), { kg: 2.26, use: 'used', fish: 9 });
  assert.deepEqual(weighedOf(mi(9), { grams: 1500, fish: 6 }), { kg: 1.5, use: 'mismatch', fish: 6 });
  assert.deepEqual(weighedOf(mi(7), { grams: 2260, fish: 9 }), { kg: 2.26, use: 'mismatch', fish: 9 }); // 잰 뒤에 미출고로 줄었다
  assert.deepEqual(weighedOf(mi(9), { grams: 2260, fish: null }), { kg: 2.26, use: 'info', fish: null });
  assert.deepEqual(weighedOf(mi(3, 1.3), { grams: 2260, fish: 3 }), { kg: 2.26, use: 'info', fish: null }); // 부가중량
  assert.equal(weighedOf(mi(1), { grams: 1876, fish: 1 })?.kg, 1.88); // 직접 입력한 무게도 10g 단위로 맞춘다
});

test('weighedOf: kg 주문은 보여 주기만 하고, 저울에 안 올리는 단위·안 잰 줄은 없다', () => {
  assert.deepEqual(weighedOf({ quantity: 5, unit: 'kg', secondaryWeightKg: null }, { grams: 5230, fish: null }), { kg: 5.23, use: 'info', fish: null });
  assert.equal(weighedOf({ quantity: 5, unit: '팩', secondaryWeightKg: null }, { grams: 5230, fish: 5 }), null);
  assert.equal(weighedOf(mi(9), undefined), null);
});

test('resolveSalesEdit: 사람이 고친 수량·단위가 잰 무게보다 우선한다', () => {
  const order = { product: '활전갱이', quantity: 9, unit: '미' };
  const none = { productOverride: null, quantityOverride: null, unitOverride: null };
  assert.deepEqual(resolveSalesEdit(order, undefined, 2.26), { product: '활전갱이', quantity: 2.26, unit: 'kg', edited: false });
  assert.deepEqual(resolveSalesEdit(order, { ...none, productOverride: '전갱이' }, 2.26), { product: '전갱이', quantity: 2.26, unit: 'kg', edited: true });
  assert.deepEqual(resolveSalesEdit(order, { ...none, quantityOverride: 2.2, unitOverride: 'kg' }, 2.26), { product: '활전갱이', quantity: 2.2, unit: 'kg', edited: true });
  assert.deepEqual(resolveSalesEdit(order, { ...none, quantityOverride: 8 }, 2.26), { product: '활전갱이', quantity: 8, unit: '미', edited: true }); // 재기 전에 고친 값
  assert.deepEqual(resolveSalesEdit(order, none), { ...order, edited: false });
});

test('설명 글: 화면·엑셀·메시지', () => {
  const used = row({ kg: 2.26, use: 'used', fish: 9 }, 2.26, 'kg', [9, '미']);
  assert.deepEqual([weighedNote(used), weighedOrderCell(used), billedOrder(used)], ['주문 9미', '9미', '9미']);
  const byFish = { ...used, quantity: 9, unit: '미' };
  assert.deepEqual([weighedNote(byFish), billedOrder(byFish)], ['주문 9미 · 잰 무게 2.26kg', null]);
  const part = row({ kg: 1.5, use: 'mismatch', fish: 6 }, 9, '미', [9, '미']);
  assert.deepEqual([weighedNote(part), weighedOrderCell(part), billedOrder(part)], ['일부만 잼 6/9미', '9미 (일부만 잼 6/9미)', null]);
  const kg = row({ kg: 5.23, use: 'info', fish: null }, 5, 'kg', [5, 'kg']);
  assert.deepEqual([weighedNote(kg), weighedOrderCell(kg)], ['잰 무게 5.23kg', '5kg (잰 무게 5.23kg)']);
  assert.deepEqual([weighedNote(row(null, 3, '미', [3, '미'])), weighedOrderCell(row(null, 3, '미', [3, '미']))], [null, '3미']);
});
