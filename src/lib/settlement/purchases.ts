// 정산 매입 장부의 집계·입력 규칙(순수 함수). 매입은 판매 줄과 연결하지 않고 "한 줄 = 한 번의 매입"(출고일 × 품목 × 매입처)으로 적는다.
// 같은 품목을 여러 매입처에서 다른 가격에 사도 줄만 늘리면 된다. 수익은 출고일 × 품목 단위로 (판매 합계 − 매입 합계)이고 저장하지 않고 계산한다.
// 결정은 docs/decisions/2026-12-09-settlement-purchase-ledger.md.
import type { SalesRow } from './sales.ts'; // 상대 경로+.ts: 단위 테스트(node --test)가 @ 별칭을 못 푼다
import { amountOf } from './pricing.ts';
import { MAX_PRICE, MAX_PRODUCT_LEN, MAX_QUANTITY } from './sales-edit.ts';
import { parseWon, wonInputError } from '../money.ts';

// 매입 장부의 한 줄
export interface PurchaseEntry {
  id: string;
  orderDate: string;
  product: string;
  supplierId: string | null; // null = 매입처 미지정
  quantity: number; // kg
  unitPrice: number | null; // 매입 단가(원/kg)
  amount: number | null; // 직접 적은 매입 금액(원). null이면 단가 × 수량
  memo: string;
}

// 실제로 쓰는 매입 금액: 직접 적은 금액 ?? 단가 × 수량. 둘 다 없으면 아직 모른다(null).
export const entryAmount = (e: Pick<PurchaseEntry, 'amount' | 'unitPrice' | 'quantity'>): number | null => e.amount ?? (e.unitPrice === null ? null : amountOf(e.unitPrice, e.quantity));

export interface PurchaseRow {
  key: string; // 행을 구분하는 값(출고일|품목)
  orderDate: string;
  product: string;
  price: number | null; // 매입가: 그 품목의 장부 줄이 모두 금액을 알 때만 합계. 장부 줄이 없거나 하나라도 금액을 모르면 null(수익에서 뺀다)
  paid: boolean; // 그 품목의 매입처에 모두 지급했는지(매입처가 없는 줄이 있으면 false)
  salesTotal: number; // 총 판매가: 같은 출고일·같은 품목의 판매내역 판매가 합계
  salesCount: number; // 그 판매내역 줄 수(판매 없이 매입만 있으면 0)
  salesPriced: number; // 그중 판매가가 있는 줄 수(salesCount보다 작으면 총 판매가가 덜 잡힌 것이다)
}

export const purchaseKey = (orderDate: string, product: string) => `${orderDate}|${product}`;
export const paymentKey = (orderDate: string, supplierId: string) => `${orderDate}|${supplierId}`;

// 수익 = 총 판매가 − 매입가. 매입가를 알 수 없으면 수익도 알 수 없으므로 null(총 수익에서도 뺀다).
export const profitOf = (row: Pick<PurchaseRow, 'price' | 'salesTotal'>): number | null => (row.price === null ? null : row.salesTotal - row.price);

// 판매 줄과 매입 장부 줄에서 "출고일 × 품목" 행을 만든다. 판매 없이 매입만 있는 품목도 한 행이다(수익은 음수). 정렬은 출고일 → 품목명(가나다).
// paid는 지급 체크(`출고일|매입처` 키 집합)로 정한다.
export function buildPurchaseRows(sales: SalesRow[], entries: PurchaseEntry[], paidKeys: ReadonlySet<string> = new Set()): PurchaseRow[] {
  const groups = new Map<string, { sales: SalesRow[]; entries: PurchaseEntry[]; orderDate: string; product: string }>();
  const group = (orderDate: string, product: string) => {
    const key = purchaseKey(orderDate, product);
    let g = groups.get(key);
    if (!g) {
      g = { sales: [], entries: [], orderDate, product };
      groups.set(key, g);
    }
    return g;
  };
  for (const s of sales) group(s.orderDate, s.product).sales.push(s);
  for (const e of entries) group(e.orderDate, e.product).entries.push(e);
  const rows: PurchaseRow[] = [];
  for (const [key, g] of groups) {
    const priced = g.sales.filter((l) => l.price !== null);
    const amounts = g.entries.map(entryAmount);
    const bought = g.entries.filter((e, i) => (amounts[i] ?? 0) > 0); // 지급 대상: 금액이 0보다 큰 줄
    rows.push({
      key,
      orderDate: g.orderDate,
      product: g.product,
      price: g.entries.length > 0 && amounts.every((a) => a !== null) ? amounts.reduce<number>((sum, a) => sum + (a ?? 0), 0) : null,
      paid: bought.length > 0 && bought.every((e) => e.supplierId !== null && paidKeys.has(paymentKey(e.orderDate, e.supplierId))),
      salesTotal: priced.reduce((sum, l) => sum + (l.price ?? 0), 0),
      salesCount: g.sales.length,
      salesPriced: priced.length,
    });
  }
  return rows.sort((a, b) => (a.orderDate === b.orderDate ? 0 : a.orderDate < b.orderDate ? -1 : 1) || a.product.localeCompare(b.product, 'ko'));
}

export interface PurchaseTotals {
  rows: number;
  purchaseTotal: number; // 총 매입가: 매입가가 있는 행의 합
  salesTotal: number; // 총 판매가: 모든 행의 합
  profitTotal: number; // 총 수익: 매입가가 있는 행의 (총 판매가 − 매입가) 합
  missingPrice: number; // 매입가 미입력 행 수
  partialSales: number; // 판매가를 다 입력하지 않아 총 판매가가 덜 잡힌 행 수
}

export function totalsOf(rows: PurchaseRow[]): PurchaseTotals {
  const t: PurchaseTotals = { rows: rows.length, purchaseTotal: 0, salesTotal: 0, profitTotal: 0, missingPrice: 0, partialSales: 0 };
  for (const r of rows) {
    t.salesTotal += r.salesTotal;
    if (r.salesPriced < r.salesCount) t.partialSales += 1;
    const profit = profitOf(r);
    if (profit === null) {
      t.missingPrice += 1;
      continue;
    }
    t.purchaseTotal += r.price ?? 0;
    t.profitTotal += profit;
  }
  return t;
}

// ── 매입처별 합계(정산 화면의 매입 장부 아래 "매입처별 지급") ───────────────────

export interface SupplierProductLine {
  product: string;
  quantity: number; // 장부 줄의 수량 합
  lines: number;
  purchase: number; // 매입 금액 합(금액을 모르는 줄은 0)
  missing: number; // 금액을 모르는 줄 수
}

export interface SupplierGroup {
  supplierId: string | null; // null = 매입처 미지정
  products: SupplierProductLine[];
  purchase: number;
  missing: number;
  paid: boolean;
}

// 장부 줄을 매입처 → 품목으로 모은다(매입처 이름 순서는 화면이 정한다). 매입처를 안 정한 줄은 "미지정"에 들어간다.
export function buildSupplierGroups(entries: PurchaseEntry[], paidKeys: ReadonlySet<string> = new Set()): SupplierGroup[] {
  const bySupplier = new Map<string, SupplierGroup>();
  for (const e of entries) {
    const key = e.supplierId ?? '';
    let g = bySupplier.get(key);
    if (!g) {
      g = { supplierId: e.supplierId, products: [], purchase: 0, missing: 0, paid: e.supplierId !== null && paidKeys.has(paymentKey(e.orderDate, e.supplierId)) };
      bySupplier.set(key, g);
    }
    let p = g.products.find((x) => x.product === e.product);
    if (!p) {
      p = { product: e.product, quantity: 0, lines: 0, purchase: 0, missing: 0 };
      g.products.push(p);
    }
    p.quantity += e.quantity;
    p.lines += 1;
    const amount = entryAmount(e);
    if (amount === null) {
      p.missing += 1;
      g.missing += 1;
    } else {
      p.purchase += amount;
      g.purchase += amount;
    }
  }
  for (const g of bySupplier.values()) g.products.sort((a, b) => a.product.localeCompare(b.product, 'ko'));
  return [...bySupplier.values()];
}

// ── 장부 줄 입력 규칙 ────────────────────────────────────────────────────────

// 장부 줄에 쓸 값(저장 액션이 받는다)
export interface PurchaseEntryInput {
  id: string | null; // null이면 새 줄
  product: string;
  supplierId: string | null;
  quantity: number;
  unitPrice: number | null;
  amount: number | null;
  memo: string;
}

const badMoney = (v: number | null) => v !== null && (!Number.isInteger(v) || v < 0 || v > MAX_PRICE);

// 문제가 있으면 사유, 없으면 null.
export function purchaseEntryError(f: PurchaseEntryInput): string | null {
  const product = f.product.trim();
  if (product.length < 1 || product.length > MAX_PRODUCT_LEN) return `품목명은 1~${MAX_PRODUCT_LEN}자로 입력해주세요.`;
  if (!Number.isFinite(f.quantity) || f.quantity <= 0 || f.quantity > MAX_QUANTITY || Math.round(f.quantity * 100) / 100 !== f.quantity) return `수량은 0보다 크고 ${MAX_QUANTITY.toLocaleString('ko-KR')} 이하(소수 둘째 자리까지)로 입력해주세요.`;
  if (badMoney(f.unitPrice)) return '매입 단가가 올바르지 않습니다.';
  if (badMoney(f.amount)) return '매입 금액이 올바르지 않습니다.';
  if (f.memo.trim().length > 500) return '메모는 500자 이하로 입력해주세요.';
  return null;
}

export type EntryCol = 'product' | 'supplier' | 'quantity' | 'unitPrice' | 'amount' | 'memo';
export const ENTRY_COLS: readonly EntryCol[] = ['product', 'supplier', 'quantity', 'unitPrice', 'amount', 'memo'];

// 수량 칸: "1.1", "1,200.5" 같은 숫자(소수 둘째 자리까지). 아니면 null.
export function parseQuantity(text: string): number | null {
  const t = text.replace(/[,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const q = Number(t);
  return q > 0 && q <= MAX_QUANTITY ? q : null;
}

// 장부 줄의 한 칸에 적은 글자를 반영한 줄. 바뀐 것이 없으면 null, 잘못된 값이면 { error }.
//  - 매입처: 상품 관리의 매입처 이름. 비우면 미지정.
//  - 단가·금액: 비우면 지운다. 금액을 비우면 단가 × 수량으로 돌아간다. 직접 적은 금액은 수량·단가를 고쳐도 그대로다.
export function applyEntryCell(entry: PurchaseEntry, col: EntryCol, text: string, suppliers: readonly { id: string; name: string }[]): { next: PurchaseEntry } | { error: string } | null {
  const money = col === 'unitPrice' || col === 'amount';
  const t = (money ? text.replace(/₩/g, '') : text).trim();
  if (col === 'product') {
    if (t.length < 1 || t.length > MAX_PRODUCT_LEN) return { error: `품목명은 1~${MAX_PRODUCT_LEN}자로 입력해주세요.` };
    return t === entry.product ? null : { next: { ...entry, product: t } };
  }
  if (col === 'supplier') {
    if (t === '') return entry.supplierId === null ? null : { next: { ...entry, supplierId: null } };
    const supplier = suppliers.find((x) => x.name === t) ?? suppliers.find((x) => x.name.toLowerCase() === t.toLowerCase());
    if (!supplier) return { error: `상품 관리에 없는 매입처입니다: ${t}` };
    return supplier.id === entry.supplierId ? null : { next: { ...entry, supplierId: supplier.id } };
  }
  if (col === 'quantity') {
    const q = parseQuantity(t);
    if (q === null) return { error: `수량이 올바르지 않습니다: ${t} (0보다 크고 ${MAX_QUANTITY.toLocaleString('ko-KR')} 이하, 소수 둘째 자리까지)` };
    return q === entry.quantity ? null : { next: { ...entry, quantity: q } };
  }
  if (money) {
    const problem = wonInputError(t);
    if (problem) return { error: `${col === 'unitPrice' ? '매입 단가' : '매입 금액'}: ${problem}` };
    const value = parseWon(t);
    if (col === 'unitPrice') return value === entry.unitPrice ? null : { next: { ...entry, unitPrice: value } };
    // 적은 금액이 "단가 × 수량" 그대로이면 직접 입력이 아니라 자동 계산으로 둔다(이후 수량·단가를 고치면 금액도 따라간다).
    const direct = value !== null && entry.unitPrice !== null && value === amountOf(entry.unitPrice, entry.quantity) ? null : value;
    return direct === entry.amount ? null : { next: { ...entry, amount: direct } };
  }
  if (t.length > 500) return { error: '메모는 500자 이하로 입력해주세요.' };
  return t === entry.memo ? null : { next: { ...entry, memo: t } };
}
