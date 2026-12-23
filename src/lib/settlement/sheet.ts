// 정산표(엑셀처럼 한 장으로 입력하는 화면)의 순수 로직: 고객 묶음 만들기, 칸에 적은 글자를 저장할 값으로 바꾸기, 엑셀에서 복사한 글자 나누기.
// 화면(sheet-client.tsx)은 칸 하나 수정·여러 칸 붙여넣기·아래로 채우기를 모두 editLine / editShipping 한 길로 처리한다. 결정은 docs/decisions/2026-11-14-settlement-sheet.md.
import type { SalesRow } from './sales.ts'; // 상대 경로+.ts: 단위 테스트(node --test)가 @ 별칭을 못 푼다
import { MAX_PRODUCT_LEN, MAX_QUANTITY, MAX_UNIT_LEN, type SalesLineFields } from './sales-edit.ts';
import { amountOf, isAutoAmount, resolveLine } from './pricing.ts';
import { MAX_BOXES, shippingUnit, suggestAmount, type ShippingRow } from './shipping.ts';
import { parseWon, wonInputError } from '../money.ts';

// 표의 열(왼쪽부터). 배송비 줄은 수량(박스 수)·단가(박스당)·판매가(배송비)·메모 칸만 있다. 수익 칸은 계산값이라 입력 열에 없다.
export const SHEET_COLS = ['product', 'quantity', 'unit', 'unitPrice', 'price', 'memo'] as const;
export type SheetCol = (typeof SHEET_COLS)[number];
export const SHIPPING_COLS: readonly SheetCol[] = ['quantity', 'unitPrice', 'price', 'memo'];

// 그날 고객 카드 하나의 묶음: 상품 줄 + 배송비 줄. 사업자구분·입금은 카드 단위 값이다.
export interface SheetGroup {
  cardId: string;
  customer: string;
  terminal: string;
  sellerId: string | null;
  paid: boolean;
  lines: SalesRow[];
  shipping: ShippingRow[];
}

// 판매 줄이 나온 순서(카드 순서)대로 묶고, 배송비 줄을 같은 카드에 붙인다. 판매 줄 없이 배송비만 있는 카드는 뒤에 둔다.
export function buildGroups(sales: SalesRow[], shipping: ShippingRow[]): SheetGroup[] {
  const byCard = new Map<string, SheetGroup>();
  for (const r of sales) {
    let g = byCard.get(r.cardId);
    if (!g) {
      g = { cardId: r.cardId, customer: r.customer, terminal: r.terminal, sellerId: r.sellerId, paid: r.paid, lines: [], shipping: [] };
      byCard.set(r.cardId, g);
    }
    g.lines.push(r);
  }
  for (const s of shipping) {
    let g = byCard.get(s.cardId);
    if (!g) {
      g = { cardId: s.cardId, customer: s.customer, terminal: s.terminal, sellerId: s.sellerId, paid: s.paid, lines: [], shipping: [] };
      byCard.set(s.cardId, g);
    }
    g.shipping.push(s);
  }
  return [...byCard.values()];
}

// 고객 합계: 판매가를 입력한 상품 줄 + 배송비(자동 산정 포함, 뺀 줄은 0원)
export function groupTotals(g: SheetGroup): { goods: number; shipping: number; total: number; unpriced: number } {
  const goods = g.lines.reduce((sum, l) => sum + (l.price ?? 0), 0);
  const shipping = g.shipping.reduce((sum, s) => sum + (s.amount ?? 0), 0);
  return {
    goods,
    shipping,
    total: goods + shipping,
    unpriced: g.lines.filter((l) => l.price === null).length,
  };
}

// 줄에서 고친 값(own)과 날짜별 품목 단가표로 "실제로 쓰는 값"을 다시 계산한 줄(칸을 고치거나 단가표를 고치면 화면이 이 함수로 다시 그려진다).
export function withEffective(row: SalesRow): SalesRow {
  return { ...row, ...resolveLine(row, row.quantity) };
}

// 수량 칸: "1.1", "1,200.5" 같은 숫자(소수 둘째 자리까지). 아니면 null.
function parseQuantity(text: string): number | null {
  const t = text.replace(/[,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const q = Number(t);
  return q > 0 && q <= MAX_QUANTITY ? q : null;
}

export type CellError = { error: string };
export interface LineEdit {
  fields: SalesLineFields; // 서버에 보낼 값
  view: Partial<SalesRow>; // 화면에 바로 보일 값
}

// 상품 줄의 한 칸에 적은 글자를 저장할 값으로 바꾼다. 바뀐 것이 없으면 null, 잘못된 값이면 { error }.
//  - 품목·수량·단위: 비우면 주문 목록 값(다 잰 줄의 수량·단위는 잰 무게)으로 되돌린다. 그 값과 같아지면 수정값을 지운다(null).
//  - 단가·판매가: 줄에서 직접 고친 값(own)이다. 비우면 지우고 날짜별 품목 단가표를 따른다.
//    판매가는 줄에 값이 없으면 "단가 × 수량"으로 계산된다. 직접 적은 총액이 단가 × 수량 그대로이면 단가나 수량을 고칠 때 다시 계산하고, 보정한 총액은 건드리지 않는다.
//  view에는 own 값만 담는다 — 실제로 쓰는 값(effective)은 withEffective가 단가표와 함께 다시 계산한다.
export function editLine(row: SalesRow, col: SheetCol, text: string): LineEdit | CellError | null {
  const money = col === 'unitPrice' || col === 'price';
  const t = (money ? text.replace(/₩/g, '') : text).trim(); // 엑셀의 통화 서식(₩1,000)을 그대로 붙여넣을 수 있게
  const o = row.original;
  // 칸을 비우면 돌아갈 값: 다 잰 줄은 잰 무게, 아니면 주문 목록 값
  const measured = row.weighed?.use === 'used' ? row.weighed.kg : null;
  const base = measured === null ? { quantity: o.quantity, unit: o.unit } : { quantity: measured, unit: 'kg' };
  const withEdited = (view: Partial<SalesRow>): Partial<SalesRow> => {
    const next = { product: view.product ?? row.product, quantity: view.quantity ?? row.quantity, unit: view.unit ?? row.unit };
    return { ...view, edited: next.product !== o.product || next.quantity !== base.quantity || next.unit !== base.unit };
  };
  // 총액이 "단가 × 수량" 그대로 저장돼 있으면 새 수량으로 다시 계산한다.
  const withAmount = (quantity: number, fields: SalesLineFields, view: Partial<SalesRow>): LineEdit => {
    if (quantity !== row.quantity && isAutoAmount(row.priceOwn, row.unitPriceOwn, row.quantity)) {
      fields.price = amountOf(row.unitPriceOwn as number, quantity);
      view.priceOwn = fields.price;
    }
    return { fields, view: withEdited(view) };
  };
  // 다 잰 줄은 수량과 단위를 늘 함께 저장한다: 수량만 저장하면 나중에 계량 기록을 지웠을 때 "2.2미"처럼 짝이 어긋난다.
  const editPair = (quantity: number, unit: string): LineEdit => {
    const back = quantity === base.quantity && unit === base.unit;
    return withAmount(quantity, { quantity: back ? null : quantity, unit: back ? null : unit }, { quantity, unit });
  };
  if (col === 'product' || col === 'unit') {
    const max = col === 'product' ? MAX_PRODUCT_LEN : MAX_UNIT_LEN;
    const value = t === '' ? (col === 'unit' ? base.unit : o.product) : t;
    if (value.length > max) return { error: `${col === 'product' ? '품목명' : '단위'}은 ${max}자 이하로 입력해주세요.` };
    if (value === row[col]) return null;
    if (col === 'unit' && measured !== null) {
      if (t === '') return editPair(base.quantity, base.unit);
      // 잰 무게를 쓰던 줄의 단위를 주문 단위로 고치면(마리당 가격) 수량도 주문한 마리 수로 돌린다.
      return editPair(value === o.unit && row.quantity === base.quantity ? o.quantity : row.quantity, value);
    }
    return { fields: { [col]: value === o[col] ? null : value }, view: withEdited({ [col]: value }) };
  }
  if (col === 'quantity') {
    const q = t === '' ? base.quantity : parseQuantity(t);
    if (q === null) return { error: `수량이 올바르지 않습니다: ${t} (0보다 크고 ${MAX_QUANTITY.toLocaleString('ko-KR')} 이하, 소수 둘째 자리까지)` };
    if (measured !== null) {
      const unit = t === '' ? base.unit : row.unit;
      return q === row.quantity && unit === row.unit ? null : editPair(q, unit);
    }
    if (q === row.quantity) return null;
    return withAmount(q, { quantity: q === o.quantity ? null : q }, { quantity: q });
  }
  if (money) {
    const problem = wonInputError(t);
    if (problem) return { error: `${col === 'unitPrice' ? '단가' : '판매가'}: ${problem}` };
    const next = parseWon(t);
    const own = col === 'unitPrice' ? row.unitPriceOwn : row.priceOwn;
    if (next === own) return null;
    const fields: SalesLineFields = {};
    const view: Partial<SalesRow> = {};
    if (col === 'unitPrice') {
      fields.unitPrice = next;
      view.unitPriceOwn = next;
      if (next !== null && isAutoAmount(row.priceOwn, row.unitPriceOwn, row.quantity)) {
        fields.price = amountOf(next, row.quantity);
        view.priceOwn = fields.price;
      }
    } else {
      fields.price = next;
      view.priceOwn = next;
    }
    return { fields, view };
  }
  if (t.length > 500) return { error: '메모는 500자 이하로 입력해주세요.' };
  if (t === row.memo) return null;
  return { fields: { memo: t }, view: { memo: t } };
}

// 배송비 줄의 한 칸에 적은 글자를 반영한 줄(저장할 전체 값). 바뀐 것이 없으면 null, 잘못된 값이면 { error }. 배송비 줄에 없는 칸은 null.
//  - 수량 칸 = 박스 수. 금액이 "박스 수 × 단가" 그대로(자동 산정 줄 포함)이면 박스 수에 맞춰 금액도 다시 계산한다. 직접 적은 다른 금액은 그대로 둔다.
//  - 단가 칸 = 박스당 금액. 적으면 금액 = 박스 수 × 단가로 저장한다. 비우면 변경 없음(금액을 지우려면 판매가 칸을 비운다).
//  - 판매가 칸 = 배송비 금액. 비우면 0원(그날 뺀 것과 같다).
export function editShipping(row: ShippingRow, col: SheetCol, text: string): { next: ShippingRow } | CellError | null {
  const t = (col === 'price' || col === 'unitPrice' ? text.replace(/₩/g, '') : text).trim();
  if (col === 'quantity') {
    if (t === '') return null;
    const boxes = /^\d+$/.test(t.replace(/,/g, '')) ? Number(t.replace(/,/g, '')) : NaN;
    if (!Number.isInteger(boxes) || boxes > MAX_BOXES) return { error: `박스 수가 올바르지 않습니다: ${t} (0~${MAX_BOXES.toLocaleString('ko-KR')} 사이 정수)` };
    if (boxes === row.boxes) return null;
    const unit = shippingUnit(row);
    const follows = row.amount !== null && unit !== null && row.amount === suggestAmount(unit, row.boxes); // 금액이 박스 수 × 단가 그대로
    const amount = follows && unit !== null ? suggestAmount(unit, boxes) : row.amount;
    return { next: { ...row, boxes, amount, saved: row.saved || amount !== null } }; // 금액 없는 자동 줄(퀵)은 단가를 적을 때까지 저장하지 않는다
  }
  if (col === 'unitPrice') {
    if (t === '') return null;
    const problem = wonInputError(t);
    if (problem) return { error: `단가: ${problem}` };
    const unit = parseWon(t);
    if (unit === null) return null;
    const amount = suggestAmount(unit, row.boxes);
    if (amount === row.amount && row.saved) return null;
    return { next: { ...row, amount, saved: true } };
  }
  if (col === 'price') {
    const problem = wonInputError(t);
    if (problem) return { error: `배송비: ${problem}` };
    const amount = parseWon(t) ?? 0;
    if (amount === row.amount && row.saved) return null;
    return { next: { ...row, amount, saved: true } };
  }
  if (col === 'memo') {
    if (t.length > 500) return { error: '메모는 500자 이하로 입력해주세요.' };
    if (t === row.memo) return null;
    if (!row.saved && row.amount === null) return { error: '금액(또는 단가)을 먼저 입력해주세요. 금액이 없는 퀵 줄에는 메모만 저장할 수 없습니다.' };
    return { next: { ...row, memo: t, saved: true } };
  }
  return null;
}

// 한 줄의 여러 칸을 한꺼번에 고친다(여러 칸 붙여넣기). 앞 칸의 결과를 반영한 줄에 다음 칸을 적용해서, 수량과 단가를 같이 붙여넣어도 판매가가 한 번에 맞게 계산된다.
export function editLineCells(row: SalesRow, cells: [SheetCol, string][]): LineEdit | CellError | null {
  let current = row;
  let fields: SalesLineFields = {};
  let view: Partial<SalesRow> = {};
  for (const [col, text] of cells) {
    const edit = editLine(current, col, text);
    if (edit === null) continue;
    if ('error' in edit) return edit;
    fields = { ...fields, ...edit.fields };
    view = { ...view, ...edit.view };
    current = { ...current, ...edit.view };
  }
  return Object.keys(fields).length === 0 ? null : { fields, view };
}

export function editShippingCells(row: ShippingRow, cells: [SheetCol, string][]): { next: ShippingRow } | CellError | null {
  let current = row;
  let changed = false;
  for (const [col, text] of cells) {
    const edit = editShipping(current, col, text);
    if (edit === null) continue;
    if ('error' in edit) return edit;
    current = edit.next;
    changed = true;
  }
  return changed ? { next: current } : null;
}

// 엑셀·구글 시트에서 복사한 글자(줄은 줄바꿈, 칸은 탭)를 2차원으로 나눈다. 맨 끝의 빈 줄은 뺀다.
export function parseClipboard(text: string): string[][] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  return lines.map((l) => l.split('\t'));
}

// 여러 칸을 복사한 것인지(탭이나 줄바꿈이 있는지). 한 칸이면 브라우저 기본 붙여넣기에 맡긴다.
export const isMultiCell = (text: string): boolean => parseClipboard(text).length > 1 || text.includes('\t');
