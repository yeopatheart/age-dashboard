import test from 'node:test';
import assert from 'node:assert/strict';
import { applyEntryCell, buildPurchaseRows, buildSupplierGroups, entryAmount, paymentKey, profitOf, purchaseEntryError, totalsOf, type PurchaseEntry, type PurchaseEntryInput } from './settlement/purchases.ts';
import type { SalesRow } from './settlement/sales.ts';

const sale = (orderDate: string, product: string, price: number | null): SalesRow => ({
  itemId: `${orderDate}-${product}-${price}`,
  orderDate,
  cardId: 'c',
  customer: '엔야',
  terminal: '남부',
  secondaryWeightKg: null,
  weighed: null,
  product,
  quantity: 1,
  unit: 'kg',
  sellerId: null,
  price,
  unitPrice: null,
  unitPriceOwn: null,
  priceOwn: null,
  original: { product, quantity: 1, unit: 'kg' },
  edited: false,
  paid: false,
  memo: '',
});
let n = 0;
const entry = (orderDate: string, product: string, over: Partial<PurchaseEntry> = {}): PurchaseEntry => ({
  id: `e${++n}`, orderDate, product, supplierId: null, quantity: 1, unitPrice: null, amount: null, memo: '', ...over,
});
const suppliers = [{ id: 's1', name: '통영수산' }, { id: 's2', name: '거제수산' }];

test('entryAmount: 직접 적은 금액이 우선, 없으면 단가 × 수량(반올림), 둘 다 없으면 모른다', () => {
  assert.equal(entryAmount({ amount: 5000, unitPrice: 9000, quantity: 2 }), 5000);
  assert.equal(entryAmount({ amount: null, unitPrice: 9500, quantity: 4.5 }), 42750);
  assert.equal(entryAmount({ amount: null, unitPrice: 1000, quantity: 0.333 }), 333);
  assert.equal(entryAmount({ amount: null, unitPrice: null, quantity: 3 }), null);
});

test('같은 품목을 여러 매입처에서 다른 단가로 사도 품목 하나로 합치고, 판매와 매입은 품목으로만 맞춘다', () => {
  const rows = buildPurchaseRows(
    [sale('2026-12-01', '활고등어', 100000), sale('2026-12-01', '활고등어', 50000)],
    [entry('2026-12-01', '활고등어', { supplierId: 's1', quantity: 10, unitPrice: 9000 }), entry('2026-12-01', '활고등어', { supplierId: 's2', quantity: 4.5, unitPrice: 9500 })],
  );
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].salesTotal, rows[0].price, profitOf(rows[0])], [150000, 132750, 17250]);
});

test('매입 금액을 모르는 줄이 있으면 그 품목의 수익은 모른다. 매입이 없는 품목도 마찬가지', () => {
  const rows = buildPurchaseRows(
    [sale('2026-12-01', '광어', 3000), sale('2026-12-01', '도미', 4000), sale('2026-12-01', '전복', 5000)],
    [entry('2026-12-01', '광어', { unitPrice: 1000, quantity: 2 }), entry('2026-12-01', '도미', { unitPrice: 500 }), entry('2026-12-01', '도미', {})],
  );
  const by = Object.fromEntries(rows.map((r) => [r.product, r]));
  assert.equal(profitOf(by['광어']), 1000);
  assert.equal(by['도미'].price, null);
  assert.equal(by['전복'].price, null);
  const t = totalsOf(rows);
  assert.deepEqual([t.profitTotal, t.missingPrice, t.purchaseTotal, t.salesTotal], [1000, 2, 2000, 12000]);
});

test('판매 없이 매입만 있는 품목도 한 행이고 수익은 음수다', () => {
  const rows = buildPurchaseRows([], [entry('2026-12-01', '문어', { amount: 8000 })]);
  assert.deepEqual([rows[0].salesCount, rows[0].price, profitOf(rows[0])], [0, 8000, -8000]);
});

test('판매가가 일부만 있으면 totals가 덜 잡힌 행으로 센다', () => {
  const t = totalsOf(buildPurchaseRows([sale('2026-12-01', '광어', 3000), sale('2026-12-01', '광어', null)], [entry('2026-12-01', '광어', { amount: 1000 })]));
  assert.equal(t.partialSales, 1);
});

test('지급 완료는 그 품목의 모든 매입 줄이 지급한 매입처일 때만 true', () => {
  const paid = new Set([paymentKey('2026-12-01', 's1')]);
  const rows = buildPurchaseRows(
    [],
    [
      entry('2026-12-01', '광어', { supplierId: 's1', amount: 100 }),
      entry('2026-12-01', '전복', { supplierId: 's1', amount: 100 }),
      entry('2026-12-01', '전복', { supplierId: 's2', amount: 100 }),
      entry('2026-12-01', '도미', { supplierId: null, amount: 100 }),
      entry('2026-12-01', '숭어', { supplierId: 's2', amount: 0 }),
    ],
    paid,
  );
  assert.deepEqual(Object.fromEntries(rows.map((r) => [r.product, r.paid])), { 광어: true, 전복: false, 도미: false, 숭어: false });
});

test('행은 출고일 → 품목명 순서로 정렬한다', () => {
  const rows = buildPurchaseRows([sale('2026-12-02', '가자미', 1), sale('2026-12-01', '전복', 1)], [entry('2026-12-01', '광어', { amount: 1 })]);
  assert.deepEqual(rows.map((r) => `${r.orderDate} ${r.product}`), ['2026-12-01 광어', '2026-12-01 전복', '2026-12-02 가자미']);
});

test('매입처별 합계: 매입처 → 품목으로 모으고, 매입처 없는 줄은 미지정 그룹', () => {
  const paid = new Set([paymentKey('2026-12-01', 's1')]);
  const groups = buildSupplierGroups(
    [
      entry('2026-12-01', '광어', { supplierId: 's1', quantity: 2, unitPrice: 300 }),
      entry('2026-12-01', '광어', { supplierId: 's1', quantity: 1, amount: 300 }),
      entry('2026-12-01', '전복', { supplierId: 's2', amount: 700 }),
      entry('2026-12-01', '도미', {}),
    ],
    paid,
  );
  const s1 = groups.find((g) => g.supplierId === 's1')!;
  assert.deepEqual([s1.purchase, s1.missing, s1.paid, s1.products.length], [900, 0, true, 1]);
  assert.deepEqual([s1.products[0].quantity, s1.products[0].lines], [3, 2]);
  assert.equal(groups.find((g) => g.supplierId === 's2')!.paid, false);
  const none = groups.find((g) => g.supplierId === null)!;
  assert.deepEqual([none.purchase, none.missing, none.paid], [0, 1, false]);
});

test('applyEntryCell: 매입처는 이름으로 찾고 없는 이름은 오류, 비우면 미지정', () => {
  const e = entry('2026-12-01', '광어');
  assert.deepEqual(applyEntryCell(e, 'supplier', '거제수산', suppliers), { next: { ...e, supplierId: 's2' } });
  assert.ok('error' in (applyEntryCell(e, 'supplier', '모르는곳', suppliers) ?? {}));
  assert.equal(applyEntryCell(e, 'supplier', '', suppliers), null);
  assert.deepEqual(applyEntryCell({ ...e, supplierId: 's1' }, 'supplier', '', suppliers), { next: { ...e, supplierId: null } });
});

test('applyEntryCell: 수량은 소수 둘째 자리까지, 단가·금액은 원 단위 정수', () => {
  const e = entry('2026-12-01', '광어');
  assert.deepEqual(applyEntryCell(e, 'quantity', '1,200.5', suppliers), { next: { ...e, quantity: 1200.5 } });
  assert.ok('error' in (applyEntryCell(e, 'quantity', '0', suppliers) ?? {}));
  assert.ok('error' in (applyEntryCell(e, 'quantity', '1.234', suppliers) ?? {}));
  assert.deepEqual(applyEntryCell(e, 'unitPrice', '₩9,000', suppliers), { next: { ...e, unitPrice: 9000 } });
  assert.ok('error' in (applyEntryCell(e, 'unitPrice', '1.5', suppliers) ?? {}));
  assert.ok('error' in (applyEntryCell(e, 'amount', '-5', suppliers) ?? {}));
});

test('applyEntryCell: 금액이 단가 × 수량 그대로이면 자동 계산으로 두고, 다르면 직접 입력으로 저장한다', () => {
  const e = entry('2026-12-01', '활고등어', { quantity: 10, unitPrice: 9000 });
  assert.equal(applyEntryCell(e, 'amount', '90,000', suppliers), null); // 이미 자동(null)과 같은 값
  assert.deepEqual(applyEntryCell(e, 'amount', '88000', suppliers), { next: { ...e, amount: 88000 } });
  assert.deepEqual(applyEntryCell({ ...e, amount: 88000 }, 'amount', '90000', suppliers), { next: { ...e, amount: null } });
  assert.deepEqual(applyEntryCell({ ...e, amount: 88000 }, 'amount', '', suppliers), { next: { ...e, amount: null } });
});

test('applyEntryCell: 품목명은 비울 수 없고, 같은 값은 변경 없음', () => {
  const e = entry('2026-12-01', '광어', { memo: 'a' });
  assert.ok('error' in (applyEntryCell(e, 'product', ' ', suppliers) ?? {}));
  assert.equal(applyEntryCell(e, 'product', ' 광어 ', suppliers), null);
  assert.equal(applyEntryCell(e, 'memo', 'a', suppliers), null);
});

test('purchaseEntryError: 품목·수량·금액 범위를 검사한다', () => {
  const ok: PurchaseEntryInput = { id: null, product: '광어', supplierId: null, quantity: 1.5, unitPrice: 9000, amount: null, memo: '' };
  assert.equal(purchaseEntryError(ok), null);
  assert.ok(purchaseEntryError({ ...ok, product: '' }));
  assert.ok(purchaseEntryError({ ...ok, quantity: 0 }));
  assert.ok(purchaseEntryError({ ...ok, quantity: 1.234 }));
  assert.ok(purchaseEntryError({ ...ok, unitPrice: -1 }));
  assert.ok(purchaseEntryError({ ...ok, amount: 1.5 }));
});
