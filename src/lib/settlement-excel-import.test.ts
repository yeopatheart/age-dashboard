import test from 'node:test';
import assert from 'node:assert/strict';
import { COL, PCOL, planChangeCount, planImport, type ImportContext, type ParsedWorkbook, type RawRow } from './settlement/excel-import.ts';
import type { SalesRow } from './settlement/sales.ts';
import type { ShippingCard, ShippingRow } from './settlement/shipping.ts';
import type { PurchaseEntry } from './settlement/purchases.ts';
import ExcelJS from 'exceljs';
import { buildSettlementDayWorkbook, parseSettlementDayWorkbook, type DayWorkbookInput } from './export/settlement-day.ts';

const DATE = '2026-11-14';
const CARD = '11111111-1111-4111-8111-111111111111';
const SELLER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SELLER_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const SUP = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

const sale = (over: Partial<SalesRow> = {}): SalesRow => ({
  itemId: 'item-1', cardId: CARD, orderDate: DATE, customer: '가고객', product: '광어', quantity: 3, unit: 'kg',
  original: { product: '광어', quantity: 3, unit: 'kg' }, edited: false, terminal: '동서울', secondaryWeightKg: null, weighed: null, sellerId: SELLER_A,
  price: null, unitPrice: null,
  unitPriceOwn: null, priceOwn: null, paid: false, memo: '', ...over,
});
const ship = (over: Partial<ShippingRow> = {}): ShippingRow => ({
  key: `${CARD}|bus`, cardId: CARD, orderDate: DATE, customer: '가고객', terminal: '동서울', method: 'bus', boxes: 3, rate: 10000, amount: 30000,
  saved: false, sellerId: SELLER_A, paid: false, memo: '', quickBlocked: false, ...over,
});
const card = (over: Partial<ShippingCard> = {}): ShippingCard => ({ cardId: CARD, orderDate: DATE, customer: '가고객', terminal: '동서울', quickAllowed: true, quickExpected: false, boxes: 3, rates: { bus: 10000, quick: null, parcel: null }, sellerId: SELLER_A, paid: false, ...over });
const entry = (over: Partial<PurchaseEntry> = {}): PurchaseEntry => ({ id: 'e1', orderDate: DATE, product: '광어', supplierId: SUP, quantity: 10, unitPrice: 9000, amount: null, memo: '', ...over });

const ctx = (over: Partial<ImportContext> = {}): ImportContext => ({
  date: DATE,
  sales: [sale()],
  shipping: { rows: [ship()], cards: [card()] },
  sellers: [{ id: SELLER_A, name: '열두달수산' }, { id: SELLER_B, name: '바른수산' }],
  suppliers: [{ id: SUP, name: '통영수산' }],
  purchases: [entry()],
  cardSettingsAvailable: true,
  ...over,
});
const row = (n: number, cells: RawRow['cells']): RawRow => ({ row: n, cells });
const book = (over: Partial<ParsedWorkbook> = {}): ParsedWorkbook => ({ date: DATE, main: null, purchases: null, ...over });
const mainBook = (...rows: RawRow[]): ParsedWorkbook => book({ main: rows });
const purchaseBook = (...rows: RawRow[]): ParsedWorkbook => book({ purchases: rows });

// 상품 줄·배송비 줄(고객 단위 값은 지금 DB 값 그대로 반복해 둔다)
const lineRow = (n: number, cells: RawRow['cells'] = {}) => row(n, { [COL.key]: 'item:item-1', [COL.seller]: '열두달수산', [COL.paid]: null, ...cells });
const busRow = (n: number, cells: RawRow['cells'] = {}) => row(n, { [COL.key]: `ship:${CARD}|bus`, [COL.seller]: '열두달수산', [COL.paid]: null, ...cells });

test('시트가 파일에 없으면 건너뛴 시트로 알린다', () => {
  assert.deepEqual(planImport(ctx(), book({ main: [] })).skippedSheets, ['매입']);
  assert.deepEqual(planImport(ctx(), book()).skippedSheets, ['정산', '매입']);
});

test('정산일이 없거나 다른 날짜면 가져올 수 없다', () => {
  assert.equal(planImport(ctx(), book({ date: null })).errors.length, 1);
  assert.match(planImport(ctx(), book({ date: '2026-11-15', main: [] })).errors[0].message, /다른 날짜/);
});

// ── 정산 시트: 상품 줄 ────────────────────────────────────────────────────────

test('상품 줄: 값이 그대로이면 변경이 없고, 고친 칸만 변경으로 읽는다', () => {
  assert.equal(planChangeCount(planImport(ctx(), mainBook(lineRow(3, { [COL.quantity]: 3, [COL.unit]: 'kg' })))), 0);
  const plan = planImport(ctx(), mainBook(lineRow(3, { [COL.quantity]: 4, [COL.unitPrice]: 28000 })));
  assert.deepEqual(plan.errors, []);
  assert.equal(plan.sales.length, 1);
  assert.deepEqual(plan.sales[0].fields, { quantity: 4, unitPrice: 28000 });
});

test('상품 줄: 잰 무게가 수량인 줄은 그대로 두면 변경이 없고, 고치면 수량과 단위를 함께 저장한다', () => {
  const weighed = ctx({ sales: [sale({ quantity: 2.26, unit: 'kg', original: { product: '광어', quantity: 9, unit: '미' }, weighed: { kg: 2.26, use: 'used', fish: 9 } })] });
  assert.equal(planChangeCount(planImport(weighed, mainBook(lineRow(3, { [COL.quantity]: 2.26, [COL.unit]: 'kg' })))), 0);
  const priced = planImport(weighed, mainBook(lineRow(3, { [COL.quantity]: 2.26, [COL.unit]: 'kg', [COL.unitPrice]: 28000 })));
  assert.deepEqual(priced.sales.map((c) => c.fields), [{ unitPrice: 28000 }]);
  const byFish = planImport(weighed, mainBook(lineRow(3, { [COL.quantity]: 9, [COL.unit]: '미' })));
  assert.deepEqual(byFish.sales.map((c) => c.fields), [{ quantity: 9, unit: '미' }]);
});

test('상품 줄: 금액을 직접 고치면 그 값이 저장되고, 잘못된 값은 오류다', () => {
  assert.deepEqual(planImport(ctx(), mainBook(lineRow(3, { [COL.amount]: 90000 }))).sales[0].fields, { price: 90000 });
  const bad = planImport(ctx(), mainBook(lineRow(3, { [COL.quantity]: 'abc' })));
  assert.equal(bad.errors.length, 1);
  assert.match(bad.errors[0].message, /수량/);
});

// ── 정산 시트: 고객 단위 값 ───────────────────────────────────────────────────

test('고객 단위: 한 고객의 줄마다 같은 값이면 고객 변경 한 건이다', () => {
  const plan = planImport(ctx(), mainBook(lineRow(3, { [COL.seller]: '바른수산', [COL.paid]: '완료' }), busRow(4, { [COL.seller]: '바른수산', [COL.paid]: '완료' })));
  assert.deepEqual(plan.errors, []);
  assert.equal(plan.cards.length, 1);
  assert.deepEqual([plan.cards[0].sellerId, plan.cards[0].paid], [SELLER_B, true]);
});

test('고객 단위: 한 고객 안에서 값이 다르면 오류다(사업자구분·입금 각각)', () => {
  const seller = planImport(ctx(), mainBook(lineRow(3, { [COL.seller]: '바른수산' }), busRow(4)));
  assert.equal(seller.errors.length, 1);
  assert.match(seller.errors[0].message, /사업자구분.이 다릅니다/);
  const paid = planImport(ctx(), mainBook(lineRow(3, { [COL.paid]: '완료' }), busRow(4)));
  assert.match(paid.errors[0].message, /입금.이 다릅니다/);
});

test('고객 단위: 입금 빈칸은 미입금이고(완료·Y 모두 입금), 모르는 사업자·입금 글자는 오류다', () => {
  const paidNow = ctx({ sales: [sale({ paid: true })], shipping: { rows: [ship({ paid: true })], cards: [card({ paid: true })] } });
  const unpaid = planImport(paidNow, mainBook(lineRow(3)));
  assert.equal(unpaid.cards[0].paid, false);
  assert.equal(planImport(ctx(), mainBook(lineRow(3, { [COL.paid]: 'Y' }))).cards[0].paid, true);
  assert.match(planImport(ctx(), mainBook(lineRow(3, { [COL.seller]: '없는수산' }))).errors[0].message, /사업자 관리에 없습니다/);
  assert.match(planImport(ctx(), mainBook(lineRow(3, { [COL.paid]: '글쎄' }))).errors[0].message, /입금/);
});

test('고객 단위: 사업자구분을 비우면 변경 없음이다', () => {
  assert.equal(planChangeCount(planImport(ctx(), mainBook(lineRow(3, { [COL.seller]: null })))), 0);
});

// ── 정산 시트: 오래된 줄 ──────────────────────────────────────────────────────

test('오래된 줄: 없어진 상품·배송비 줄은 오류가 아니라 경고로 건너뛴다', () => {
  const plan = planImport(ctx(), mainBook(row(3, { [COL.key]: 'item:gone', [COL.quantity]: 1 }), row(4, { [COL.key]: 'ship:gone|bus', [COL.quantity]: 1 }), lineRow(5, { [COL.quantity]: 4 })));
  assert.deepEqual(plan.errors, []);
  assert.equal(plan.warnings.length, 2);
  assert.equal(plan.sales.length, 1); // 나머지 줄은 그대로 반영된다
});

// ── 정산 시트: 배송비 줄 ──────────────────────────────────────────────────────

test('배송비: 자동 줄을 그대로 두면 저장하지 않고, 단가를 고치면 금액 = 박스 × 단가로 저장한다', () => {
  assert.equal(planChangeCount(planImport(ctx(), mainBook(busRow(3, { [COL.quantity]: 3, [COL.unitPrice]: 10000, [COL.amount]: 30000 })))), 0);
  const plan = planImport(ctx(), mainBook(busRow(3, { [COL.quantity]: 3, [COL.unitPrice]: 12000, [COL.amount]: 36000 })));
  assert.deepEqual(plan.errors, []);
  assert.deepEqual([plan.shipping[0].input.boxes, plan.shipping[0].input.amount], [3, 36000]);
});

test('배송비: 수식이 다시 계산되지 않은 파일(금액이 그대로인데 단가·수량만 바뀜)은 수량 × 단가로 계산한다', () => {
  const unit = planImport(ctx(), mainBook(busRow(3, { [COL.quantity]: 3, [COL.unitPrice]: 12000, [COL.amount]: 30000 })));
  assert.equal(unit.shipping[0].input.amount, 36000);
  const boxes = planImport(ctx(), mainBook(busRow(3, { [COL.quantity]: 4, [COL.unitPrice]: 10000, [COL.amount]: 30000 })));
  assert.deepEqual([boxes.shipping[0].input.boxes, boxes.shipping[0].input.amount], [4, 40000]);
});

test('배송비: 금액을 직접 덮어쓰면 그 값이 우선한다(박스 수 × 단가와 달라도)', () => {
  const plan = planImport(ctx(), mainBook(busRow(3, { [COL.quantity]: 3, [COL.unitPrice]: 10000, [COL.amount]: 25000 })));
  assert.deepEqual(plan.errors, []);
  assert.equal(plan.shipping[0].input.amount, 25000);
});

test('배송비: 금액 없는 퀵 줄은 단가를 적을 때까지 변경이 없고, 단가를 적으면 박스 × 단가가 저장된다', () => {
  const quick = ship({ key: `${CARD}|quick`, method: 'quick', rate: null, amount: null });
  const withQuick = ctx({ shipping: { rows: [ship(), quick], cards: [card({ quickExpected: true })] } });
  const quickRow = (cells: RawRow['cells']) => row(4, { [COL.key]: `ship:${CARD}|quick`, [COL.seller]: '열두달수산', [COL.quantity]: 3, ...cells });
  assert.equal(planChangeCount(planImport(withQuick, mainBook(quickRow({})))), 0);
  const plan = planImport(withQuick, mainBook(quickRow({ [COL.unitPrice]: 15000 })));
  assert.deepEqual(plan.errors, []);
  assert.deepEqual([plan.shipping[0].input.method, plan.shipping[0].input.amount], ['quick', 45000]);
});

test('키 없는 줄은 엑셀로 새로 만들 수 없다(오류), 알 수 없는 키·같은 키 두 번도 오류다', () => {
  const noKey = planImport(ctx(), mainBook(row(9, { [COL.customer]: '가고객', [COL.kind]: '배송비', [COL.product]: '택배', [COL.quantity]: 2, [COL.amount]: 7000 })));
  assert.equal(noKey.errors.length, 1);
  assert.match(noKey.errors[0].message, /키가 없는 줄/);
  assert.match(planImport(ctx(), mainBook(row(3, { [COL.key]: 'zzz:1' }))).errors[0].message, /키/);
  assert.match(planImport(ctx(), mainBook(lineRow(3), lineRow(4))).errors[0].message, /같은 키/);
});

test('배송비: 메모를 적으면 그 줄에 저장되고, 빈 칸·같은 값은 변경이 없다', () => {
  const plan = planImport(ctx(), mainBook(busRow(3, { [COL.quantity]: 3, [COL.unitPrice]: 10000, [COL.amount]: 30000, [COL.memo]: '새벽 출발' })));
  assert.deepEqual(plan.errors, []);
  assert.deepEqual([plan.shipping[0].input.memo, plan.shipping[0].input.amount], ['새벽 출발', 30000]);
  const same = ctx({ shipping: { rows: [ship({ memo: '새벽 출발' })], cards: [card()] } });
  assert.equal(planChangeCount(planImport(same, mainBook(busRow(3, { [COL.memo]: '새벽 출발' })))), 0);
});

// ── 매입 시트 ─────────────────────────────────────────────────────────────────

const entryRow = (n: number, cells: RawRow['cells'] = {}) => row(n, { [PCOL.key]: 'entry:e1', [PCOL.product]: '광어', [PCOL.supplier]: '통영수산', [PCOL.quantity]: 10, [PCOL.unitPrice]: 9000, [PCOL.amount]: 90000, ...cells });

test('매입: 그대로이면 변경이 없고, 고친 칸은 줄 전체 값으로 수정된다', () => {
  assert.equal(planChangeCount(planImport(ctx(), purchaseBook(entryRow(2)))), 0);
  const plan = planImport(ctx(), purchaseBook(entryRow(2, { [PCOL.unitPrice]: 9500, [PCOL.amount]: 90000 }))); // 수식이 다시 계산되지 않은 파일
  assert.deepEqual(plan.errors, []);
  assert.equal(plan.purchases.length, 1);
  assert.deepEqual([plan.purchases[0].id, plan.purchases[0].input.unitPrice, plan.purchases[0].input.amount], ['e1', 9500, null]); // 금액은 자동(단가 × 수량)으로 남는다
  assert.equal(planImport(ctx(), purchaseBook(entryRow(2, { [PCOL.amount]: 80000 }))).purchases[0].input.amount, 80000); // 직접 덮어쓴 금액
});

test('매입: 장부에 없는 줄(이미 지워짐)은 경고로 건너뛰고, 파일에 없는 장부 줄은 지우지 않는다', () => {
  const plan = planImport(ctx(), purchaseBook(row(3, { [PCOL.key]: 'entry:gone', [PCOL.product]: '광어' })));
  assert.deepEqual(plan.errors, []);
  assert.equal(plan.warnings.length, 1);
  assert.equal(planChangeCount(plan), 0);
});

test('매입: 키 없는 새 줄은 새 매입이고, 같은 값이 이미 장부에 있으면 다시 만들지 않는다', () => {
  const fresh = row(12, { [PCOL.product]: '참돔', [PCOL.supplier]: '통영수산', [PCOL.quantity]: 5, [PCOL.unitPrice]: 20000, [PCOL.amount]: 100000 });
  const plan = planImport(ctx(), purchaseBook(entryRow(2), fresh));
  assert.deepEqual(plan.errors, []);
  assert.equal(plan.purchases.length, 1);
  assert.deepEqual([plan.purchases[0].id, plan.purchases[0].input.product, plan.purchases[0].input.amount], [null, '참돔', null]);
  // 같은 파일을 다시 가져오는 경우: 방금 만든 줄이 장부에 있다
  const again = ctx({ purchases: [entry(), entry({ id: 'e2', product: '참돔', quantity: 5, unitPrice: 20000 })] });
  const retry = planImport(again, purchaseBook(entryRow(2), fresh));
  assert.equal(retry.purchases.length, 0);
  assert.equal(retry.warnings.length, 1);
});

test('매입: 미리 만들어 둔 품목 줄(품목만 있음)은 매입을 적기 전까지 건너뛰고, 수량을 적으면 새 매입이 된다', () => {
  const premade = (cells: RawRow['cells'] = {}) => row(4, { [PCOL.product]: '참돔', ...cells });
  const empty = planImport(ctx(), purchaseBook(premade()));
  assert.deepEqual(empty.errors, []);
  assert.equal(planChangeCount(empty), 0);
  const plan = planImport(ctx(), purchaseBook(premade({ [PCOL.supplier]: '통영수산', [PCOL.quantity]: 5, [PCOL.unitPrice]: 20000 })));
  assert.deepEqual(plan.purchases.map((p) => [p.id, p.input.product, p.input.supplierId, p.input.quantity]), [[null, '참돔', SUP, 5]]);
  assert.match(planImport(ctx(), purchaseBook(premade({ [PCOL.unitPrice]: 20000 }))).errors[0].message, /수량/); // 단가만 적고 수량이 없으면 오류
});

test('매입: 이미 있는 줄의 품목(회색)을 고쳐도 반영하지 않는다', () => {
  assert.equal(planChangeCount(planImport(ctx(), purchaseBook(entryRow(2, { [PCOL.product]: '참돔' })))), 0);
});

test('매입: 미리 만들어 둔 품목 줄(품목만 있음)은 매입을 적기 전까지 건너뛰고, 수량을 적으면 새 매입이 된다', () => {
  const premade = (cells: RawRow['cells'] = {}) => row(4, { [PCOL.product]: '참돔', ...cells });
  const empty = planImport(ctx(), purchaseBook(premade()));
  assert.deepEqual(empty.errors, []);
  assert.equal(planChangeCount(empty), 0);
  const plan = planImport(ctx(), purchaseBook(premade({ [PCOL.supplier]: '통영수산', [PCOL.quantity]: 5, [PCOL.unitPrice]: 20000 })));
  assert.deepEqual(plan.purchases.map((p) => [p.id, p.input.product, p.input.supplierId, p.input.quantity]), [[null, '참돔', SUP, 5]]);
  assert.match(planImport(ctx(), purchaseBook(premade({ [PCOL.unitPrice]: 20000 }))).errors[0].message, /수량/); // 단가만 적고 수량이 없으면 오류
});

test('매입: 이미 있는 줄의 품목(회색)을 고쳐도 반영하지 않는다', () => {
  assert.equal(planChangeCount(planImport(ctx(), purchaseBook(entryRow(2, { [PCOL.product]: '참돔' })))), 0);
});

test('매입: 매입을 적은 새 줄은 수량이 있어야 하고, 모르는 매입처·잘못된 금액은 오류다', () => {
  assert.match(planImport(ctx(), purchaseBook(row(12, { [PCOL.product]: '참돔', [PCOL.memo]: '메모만' }))).errors[0].message, /수량/);
  assert.match(planImport(ctx(), purchaseBook(row(12, { [PCOL.product]: '참돔', [PCOL.supplier]: '없는곳', [PCOL.quantity]: 1 }))).errors[0].message, /매입처/);
  assert.equal(planImport(ctx(), purchaseBook(entryRow(2, { [PCOL.unitPrice]: '1.5' }))).errors.length, 1);
  assert.equal(planImport(ctx(), purchaseBook(row(12, {}))).purchases.length, 0); // 빈 줄은 건너뛴다
});

test('매입: 장부 테이블이 없으면(0082 전) 줄이 있을 때 오류다', () => {
  assert.match(planImport(ctx({ purchases: null }), purchaseBook(entryRow(2))).errors[0].message, /0082/);
  assert.equal(planImport(ctx({ purchases: null }), purchaseBook()).errors.length, 0);
});

// ── 엑셀 파일 왕복(내보내기 → 읽기 → 계획) ───────────────────────────────────

const input = (): DayWorkbookInput => ({
  date: DATE,
  sales: [
    sale({ unitPrice: 28000, price: 84000, memo: '현금' }),
    sale({ itemId: 'item-2', product: '참돔', original: { product: '참돔', quantity: 3, unit: 'kg' }, price: 4500, priceOwn: 4500 }),
  ],
  shipping: [ship(), ship({ key: `${CARD}|quick`, method: 'quick', rate: null, amount: null })],
  sellers: [{ id: SELLER_A, name: '열두달수산' }, { id: SELLER_B, name: '바른수산' }],
  suppliers: [{ id: SUP, name: '통영수산' }],
  purchases: [entry(), entry({ id: 'e2', supplierId: null, quantity: 2, unitPrice: null, memo: '현금' })],
});
const roundCtx = (): ImportContext => ctx({ sales: input().sales, shipping: { rows: input().shipping!, cards: [card({ quickExpected: true })] }, purchases: input().purchases });

async function roundTrip(edit?: (wb: ExcelJS.Workbook) => void): Promise<ParsedWorkbook> {
  const blob = await buildSettlementDayWorkbook(input());
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await blob.arrayBuffer());
  if (edit) edit(wb);
  return parseSettlementDayWorkbook((await wb.xlsx.writeBuffer()) as ArrayBuffer);
}

const colOf = (sheet: ExcelJS.Worksheet, header: string, headerRow: number): number => {
  let found = 0;
  sheet.getRow(headerRow).eachCell((c, i) => {
    if (c.value === header) found = i;
  });
  return found;
};
// 정산 시트의 행 번호: 1=필터 합계, 2=머리글, 3·4=상품 줄, 5·6=배송비 줄(버스·퀵). 매입 시트: 1=머리글, 2·3=매입(광어), 4=참돔 미리 만든 줄, 5~=빈 줄

test('왕복: 내보낸 파일을 고치지 않고 가져오면 변경이 없다', async () => {
  const parsed = await roundTrip();
  assert.equal(parsed.date, DATE);
  const plan = planImport(roundCtx(), parsed);
  assert.deepEqual(plan.errors, []);
  assert.deepEqual(plan.warnings, []);
  assert.equal(planChangeCount(plan), 0);
});

test('내보내기: 정산·매입 두 시트(목록·단가표 없음), 평면 표, 단가·금액·필터 합계', async () => {
  const blob = await buildSettlementDayWorkbook(input());
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await blob.arrayBuffer());
  assert.deepEqual(wb.worksheets.map((s) => s.name), ['정산', '매입', '안내', '정보']);
  const main = wb.getWorksheet('정산')!;
  const c = (name: string) => colOf(main, name, 2);
  assert.deepEqual([main.getCell(3, c('고객명')).value, main.getCell(3, c('구분')).value, main.getCell(3, c('주문')).value], ['가고객', '상품', '3kg']);
  assert.deepEqual([main.getCell(3, c('사업자구분')).value, main.getCell(5, c('사업자구분')).value], ['열두달수산', '열두달수산']); // 고객 단위 값이 모든 줄에 반복된다
  assert.equal(main.getCell(5, c('구분')).value, '배송비');
  assert.equal(main.getCell(5, c('단가')).value, 10000); // 버스는 터미널 단가가 미리 들어 있다
  assert.equal(main.getCell(6, c('단가')).value, null); // 퀵은 비어 있다
  const amount = main.getCell(5, c('금액')).value as { formula: string; result: number };
  assert.match(amount.formula, /ROUND/);
  assert.equal(amount.result, 30000);
  assert.equal(main.getCell(4, c('금액')).value, 4500); // 단가가 없는 줄의 금액은 값 그대로
  assert.equal(main.getCell(3, c('메모')).value, '현금');
  assert.equal(colOf(wb.getWorksheet('매입')!, '수량', 1) > 0, true);
  assert.equal(colOf(wb.getWorksheet('매입')!, '삭제', 1), 0);
  const total = main.getCell(1, c('금액')).value as { formula: string; result: number };
  assert.match(total.formula, /^SUBTOTAL\(109,/);
  assert.equal(total.result, 84000 + 4500 + 30000);
  assert.equal(main.getCell(7, 1).value, null); // 맨 아래 빈 줄은 없다(줄은 모두 주문에서 온다)
  const purchases = wb.getWorksheet('매입')!;
  assert.deepEqual([purchases.getCell(2, 2).value, purchases.getCell(2, 3).value, purchases.getCell(3, 3).value], ['광어', '통영수산', null]);
  // 매입을 아직 적지 않은 품목(참돔)은 줄이 미리 있고(키 없음), 그 아래에 빈 줄이 이어진다
  assert.deepEqual([purchases.getCell(4, 1).value, purchases.getCell(4, 2).value, purchases.getCell(5, 2).value], [null, '참돔', null]);
});

test('왕복: 엑셀에서 고친 칸만 변경으로 읽힌다(수식 결과·고객 단위 값·메모·퀵 단가·매입)', async () => {
  const parsed = await roundTrip((wb) => {
    const main = wb.getWorksheet('정산')!;
    const c = (name: string) => colOf(main, name, 2);
    main.getCell(4, c('금액')).value = { formula: 'A1*0+6000', result: 6000 }; // 참돔 4,500 → 6,000(수식은 계산된 값을 읽는다)
    for (const r of [3, 4, 5, 6]) {
      main.getCell(r, c('사업자구분')).value = '바른수산';
      main.getCell(r, c('입금')).value = '완료';
    }
    main.getCell(6, c('단가')).value = 15000; // 퀵: 3박스 × 15,000
    main.getCell(3, c('메모')).value = '택배 먼저'; // 상품 줄 메모(현금 → 택배 먼저)
    const purchases = wb.getWorksheet('매입')!;
    purchases.getCell(2, colOf(purchases, '단가', 1)).value = 9500;
    purchases.getCell(4, colOf(purchases, '품목', 1)).value = '참돔';
    purchases.getCell(4, colOf(purchases, '수량', 1)).value = 5;
    purchases.getCell(4, colOf(purchases, '단가', 1)).value = 20000;
  });
  const plan = planImport(roundCtx(), parsed);
  assert.deepEqual(plan.errors, []);
  assert.deepEqual(plan.sales.map((s) => s.fields), [{ memo: '택배 먼저' }, { price: 6000 }]);
  assert.deepEqual([plan.cards.length, plan.cards[0].sellerId, plan.cards[0].paid], [1, SELLER_B, true]);
  assert.deepEqual(plan.shipping.map((s) => [s.input.method, s.input.boxes, s.input.amount]), [['quick', 3, 45000]]);
  assert.deepEqual(plan.purchases.map((p) => [p.id, p.input.product, p.input.unitPrice]), [['e1', '광어', 9500], [null, '참돔', 20000]]);
});

test('왕복: 정보 시트가 없는 파일은 가져올 수 없다', async () => {
  const parsed = await roundTrip((wb) => wb.removeWorksheet(wb.getWorksheet('정보')!.id));
  assert.equal(parsed.date, null);
  assert.equal(planImport(ctx(), parsed).errors.length, 1);
});

test('내보내기: 매입 장부 테이블이 없으면(0082 전) 매입 시트를 뺀다', async () => {
  const blob = await buildSettlementDayWorkbook({ ...input(), purchases: null });
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await blob.arrayBuffer());
  assert.equal(wb.getWorksheet('매입'), undefined);
});
