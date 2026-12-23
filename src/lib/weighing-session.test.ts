import test from 'node:test';
import assert from 'node:assert/strict';
import type { ProductTile, WeighLine } from './weighing/lines.ts';
import { fakeWeightG } from './weighing/fake-weight.ts';
import { boxNoOf, customersLeft, dropRecord, fishNow, fitGroups, fitOf, G_TOLERANCE, gPieces, gRangeText, gStatusOf, gTotalG, groupRecords, isLineDone, isTileDone, leftOf, moveRecord, progressPct, rankLines, sizeText, kgText, swapRecords, type WeighRecord } from './weighing/session.ts';

function line(id: string, dailyId: string, quantity: number, boxes: number[], size: WeighLine['size'] = null): WeighLine {
  return { itemId: id, dailyId, customer: dailyId, product: '활전갱이', unit: 'mi', quantity, boxes, size };
}
function tile(lines: WeighLine[]): ProductTile {
  return { key: '활전갱이', name: '활전갱이', lines };
}
function rec(itemId: string, id = '1'): WeighRecord {
  return { id, itemId, product: '활전갱이', customer: itemId, grams: 1000, boxNo: 1, manual: false, pieces: null, fish: null, closes: false, at: 0, edited: false };
}
function gRec(itemId: string, id: string, grams: number, pieces: number | null = null, closes = false): WeighRecord {
  return { id, itemId, product: '활전갱이', customer: itemId, grams, boxNo: 0, manual: true, pieces, fish: null, closes, at: 0, edited: false };
}

test('left quantity and progress follow saved weighings', () => {
  const t = tile([line('a', 'A', 10, [1]), line('b', 'B', 8, [1, 2])]);
  assert.equal(leftOf(t, []).mi, 18);
  assert.equal(leftOf(t, [rec('a')]).mi, 8);
  assert.equal(leftOf(t, [rec('a'), rec('b', '2')]).mi, 4); // b는 박스 2개 중 1번만 담음
  assert.equal(progressPct(t, [rec('a')]), 50);
  assert.equal(customersLeft(t, [rec('a')]), 1);
  assert.equal(isTileDone(t, [rec('a'), rec('b', '2')]), false);
  assert.equal(isTileDone(t, [rec('a'), rec('b', '2'), rec('b', '3')]), true);
});

test('kg tile left is the whole order in grams until it is weighed', () => {
  const t: ProductTile = { key: '참쥐치', name: '참쥐치', lines: [{ ...line('k', 'K', 3, [1]), unit: 'kg' }] };
  assert.equal(leftOf(t, []).g, 3000);
});

test('boxNoOf picks the first box that has no weight yet', () => {
  const l = line('b', 'B', 8, [3, 4]);
  const at = (boxNo: number): WeighRecord => ({ ...rec('b', String(boxNo)), boxNo });
  assert.equal(boxNoOf(l, []), 3);
  assert.equal(boxNoOf(l, [at(3)]), 4);
  assert.equal(boxNoOf(l, [at(4)]), 3); // 앞 박스의 기록을 지운 뒤
  assert.equal(boxNoOf(l, [at(3), at(4)]), 4);
  assert.equal(boxNoOf(l, [{ ...at(3), itemId: 'other' }]), 3);
  assert.equal(boxNoOf(line('x', 'X', 3, []), []), null);
});

test('fitOf handles a one-sided range (이상·이하)', () => {
  const atLeast = line('m', 'M', 10, [1], { minG: 300, maxG: null });
  assert.equal(fitOf(atLeast, 4000).fit, 'ok');
  assert.deepEqual(fitOf(atLeast, 2500), { fit: 'bad', avgG: 250, diffG: 50 });
  assert.equal(fitOf(line('n', 'N', 10, [1], { minG: null, maxG: null }), 4000).fit, 'free');
});

test('fitOf compares the per-fish average with the size range', () => {
  const l = line('a', 'A', 10, [1], { minG: 280, maxG: 350 });
  assert.deepEqual(fitOf(l, 3200), { fit: 'ok', avgG: 320, diffG: 0 });
  assert.deepEqual(fitOf(l, 2500), { fit: 'bad', avgG: 250, diffG: 30 });
  assert.deepEqual(fitOf(l, 3800), { fit: 'bad', avgG: 380, diffG: 30 });
  assert.equal(fitOf(line('f', 'F', 10, [1]), 3000).fit, 'free');
});

test('fitOf divides by the fish per weighing when a line has two boxes', () => {
  const l = line('b', 'B', 8, [1, 2], { minG: 280, maxG: 350 }); // 한 번에 4마리
  assert.equal(fitOf(l, 1280).avgG, 320);
});

test('rankLines puts fitting lines first, then free, then the least off', () => {
  const ok = line('ok', 'A', 10, [1], { minG: 300, maxG: 340 });
  const free = line('free', 'B', 10, [1]);
  const nearBad = line('near', 'C', 10, [1], { minG: 330, maxG: 360 }); // 320g → 10 벗어남
  const farBad = line('far', 'D', 10, [1], { minG: 400, maxG: 450 }); // 320g → 80 벗어남
  const order = rankLines([farBad, nearBad, free, ok], 3200, []).map((r) => r.line.itemId);
  assert.deepEqual(order, ['ok', 'free', 'near', 'far']);
});

test('fakeWeightG makes a fitting or an off-size weight for a line', () => {
  const l = line('a', 'A', 10, [1], { minG: 280, maxG: 350 });
  const good = fakeWeightG(l, 'good', () => 0.5);
  assert.equal(fitOf(l, good).fit, 'ok');
  assert.equal(fitOf(l, fakeWeightG(l, 'bad')).fit, 'bad');
  assert.equal(fitOf(line('f', 'F', 10, [1]), fakeWeightG(line('f', 'F', 10, [1]), 'good', () => 0.5)).fit, 'free');
});

test('sizeText writes the requested size for each kind of range', () => {
  assert.equal(sizeText(null), '요구 없음');
  assert.equal(sizeText({ minG: null, maxG: null }), '요구 없음');
  assert.equal(sizeText({ minG: 280, maxG: 350 }), '요구 280~350g');
  assert.equal(sizeText({ minG: 1200, maxG: 1500 }), '요구 1,200~1,500g');
  assert.equal(sizeText({ minG: 300, maxG: null }), '요구 300g 이상');
  assert.equal(sizeText({ minG: null, maxG: 350 }), '요구 350g 이하');
});

test('kgText turns grams into kg with up to two decimals', () => {
  assert.equal(kgText(37000), '37kg');
  assert.equal(kgText(2500), '2.5kg');
  assert.equal(kgText(1250), '1.25kg');
  assert.equal(kgText(800), '0.8kg');
  assert.equal(kgText(0), '0kg');
  assert.equal(kgText(12345), '12.35kg');
});

const kgLine = (id: string, dailyId: string, quantity: number): WeighLine => ({ ...line(id, dailyId, quantity, [1]), unit: 'kg', product: '활고등어' });
const kgTile = (lines: WeighLine[]): ProductTile => ({ key: '활고등어', name: '활고등어', lines });

test('a g-order line is done only when the worker closes it', () => {
  const l = kgLine('k', 'K', 3);
  const full = [gRec('k', 'r1', 3000)]; // 주문만큼 담았어도 아직 안 끝났다
  assert.equal(isLineDone(l, full), false);
  assert.equal(isLineDone(l, [gRec('k', 'r1', 3000, null, true)]), true);
  assert.equal(isLineDone(l, [gRec('other', 'r2', 3000, null, true)]), false);
});

test('g-order left grams shrink as weights are saved and drop to zero when closed', () => {
  const t = kgTile([kgLine('a', 'A', 3), kgLine('b', 'B', 2)]);
  assert.equal(leftOf(t, []).g, 5000);
  assert.equal(leftOf(t, [gRec('a', 'r1', 1200)]).g, 3800); // a 3000-1200 + b 2000
  assert.equal(leftOf(t, [gRec('a', 'r1', 3500)]).g, 2000); // 주문보다 많이 담으면 그 줄 남은 양은 0(음수 없음)
  assert.equal(leftOf(t, [gRec('a', 'r1', 1200, null, true)]).g, 2000); // 끝낸 줄은 남은 양에 안 센다
  assert.equal(isTileDone(t, [gRec('a', 'r1', 1200, null, true), gRec('b', 'r2', 2000, null, true)]), true);
});

test('g-order totals and piece counts: basket uses the typed count, per-fish counts records', () => {
  const rows = [gRec('a', 'r1', 500), gRec('a', 'r2', 480), gRec('b', 'r3', 3240, 12), gRec('b', 'r4', 1000, 4)];
  assert.equal(gTotalG(rows, 'a'), 980);
  assert.equal(gPieces(rows, 'a'), 2);
  assert.equal(gTotalG(rows, 'b'), 4240);
  assert.equal(gPieces(rows, 'b'), 16);
});

test('g-order status follows the tolerance around the order weight', () => {
  assert.equal(G_TOLERANCE, 0.1);
  assert.equal(gStatusOf(3000, 0, 0), 'none');
  assert.equal(gStatusOf(3000, 2600, 3), 'less');
  assert.equal(gStatusOf(3000, 2700, 3), 'ok'); // 경계(-10%)는 맞다
  assert.equal(gStatusOf(3000, 3300, 3), 'ok'); // 경계(+10%)도 맞다
  assert.equal(gStatusOf(3000, 3301, 3), 'more');
  assert.equal(gRangeText(3000), '허용 2,700~3,300g');
});

test('groupRecords: one card per customer line, latest customer first, records in the order they were weighed', () => {
  const t = tile([line('a', 'A', 10, [1]), line('b', 'B', 8, [1, 2]), line('c', 'C', 3, [3])]);
  const groups = groupRecords(t, [rec('b', '1'), rec('a', '2'), rec('b', '3'), rec('other', '4')]);
  assert.deepEqual(groups.map((g) => [g.key, g.records.map((r) => r.id)]), [['b', ['1', '3']], ['a', ['2']]]);
});

test('fitGroups: fills the rows, and the last card keeps its latest weights and counts the rest', () => {
  const t = tile([line('a', 'A', 10, [1]), line('b', 'B', 8, [1]), line('c', 'C', 3, [3])]);
  const many = (item: string, n: number, from: number) => Array.from({ length: n }, (_, i) => rec(item, String(from + i)));
  const ids = (records: WeighRecord[]) => fitGroups(groupRecords(t, records), 5).map((g) => [g.key, g.records.length, g.records[0].id, g.hidden]);
  assert.deepEqual(ids([...many('a', 2, 10), ...many('b', 2, 20), ...many('c', 2, 30)]), [['c', 2, '30', 0], ['b', 2, '20', 0], ['a', 1, '11', 1]]);
  assert.deepEqual(ids(many('a', 8, 10)), [['a', 5, '13', 3]]);
  assert.deepEqual(ids([]), []);
});

test('dropRecord: deleting any weight of a finished g line opens the line again', () => {
  const g: ProductTile = { key: '대삼치', name: '대삼치', lines: [{ ...line('k', 'K', 3, [1]), unit: 'kg' }] };
  const records = [gRec('k', '1', 1500), gRec('k', '2', 1500, null, true), gRec('z', '3', 900, null, true)];
  assert.equal(isTileDone(g, records), true);
  const next = dropRecord(records, '1');
  assert.deepEqual(next.map((r) => [r.id, r.closes]), [['2', false], ['3', true]]);
  assert.equal(isTileDone(g, next), false);
  assert.equal(dropRecord(records, 'none'), records);
});

test('swapRecords: customers, boxes and order stay, only the fish change places', () => {
  const a = { ...rec('a', '1'), grams: 540, boxNo: 3, at: 10 };
  const b = { ...rec('b', '2'), grams: 820, boxNo: 5, at: 20, closes: true };
  const c = rec('c', '3');
  const next = swapRecords([a, b, c], '1', '2');
  assert.deepEqual(next.map((r) => [r.itemId, r.boxNo, r.closes, r.id, r.grams, r.at, r.edited]), [
    ['a', 3, false, '2', 820, 20, true],
    ['b', 5, true, '1', 540, 10, true],
    ['c', 1, false, '3', 1000, 0, false],
  ]);
  assert.deepEqual(swapRecords(next, '1', '2').map((r) => [r.itemId, r.id]), [['a', '1'], ['b', '2'], ['c', '3']]);
  assert.deepEqual(swapRecords([a, b], '1', '1'), [a, b]);
  assert.deepEqual(swapRecords([a, b], '1', 'none'), [a, b]);
});

test('moveRecord: the old line opens again and the new line gets its first empty box', () => {
  const from: WeighLine = { ...line('k', 'K', 3, [1]), unit: 'kg' };
  const to: WeighLine = { ...line('m', 'M', 2, [4, 6]), unit: 'kg' };
  const records = [gRec('k', '1', 1500), gRec('k', '2', 1500, null, true), { ...gRec('m', '3', 900), boxNo: 4 }];
  const next = moveRecord(records, '2', to);
  assert.deepEqual(next.map((r) => [r.id, r.itemId, r.boxNo, r.closes, r.edited]), [['1', 'k', 0, false, false], ['3', 'm', 4, false, false], ['2', 'm', 6, false, true]]);
  assert.equal(isLineDone(from, next), false);
  assert.equal(isLineDone(to, next), false);
  assert.equal(moveRecord(records, '1', from), records);
});

test('one product with both kinds of orders is one tile, and is done only when both are done', () => {
  const kg: WeighLine = { ...line('k', 'K', 3, [1]), unit: 'kg' };
  const t = tile([line('a', 'A', 4, [1]), kg]);
  assert.deepEqual(leftOf(t, []), { mi: 4, g: 3000 });
  assert.deepEqual(leftOf(t, [rec('a'), gRec('k', '2', 1200)]), { mi: 0, g: 1800 });
  assert.equal(isTileDone(t, [rec('a')]), false);
  assert.equal(isTileDone(t, [rec('a'), gRec('k', '2', 3000, null, true)]), true);
  assert.equal(customersLeft(t, [rec('a')]), 1);
});

test('a finished piece-count line opens again for only the fish that were added', () => {
  const weighed = { ...rec('a'), fish: 3 };
  const five = line('a', 'A', 5, [1]);
  assert.equal(isLineDone(line('a', 'A', 3, [1]), [weighed]), true);
  assert.equal(isLineDone(five, [weighed]), false);
  assert.deepEqual(leftOf(tile([five]), [weighed]), { mi: 2, g: 0 });
  assert.equal(fishNow(five, [weighed]), 2);
  assert.equal(isLineDone(line('a', 'A', 2, [1]), [weighed]), true); // 주문이 줄면 끝난 채로 둔다
  assert.equal(isLineDone(line('a', 'A', 3, [1, 2]), [weighed]), true); // 다 담은 뒤 박스가 나뉘어도 다시 열지 않는다
});
