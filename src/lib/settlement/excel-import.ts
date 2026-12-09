// 정산 엑셀 가져오기의 계획 만들기(순수 함수). 파일은 두 시트다: 정산(판매 + 배송비 + 고객을 한 줄씩 펼친 평면 표)과 매입(그날 매입 장부).
// 읽은 값과 지금 DB 값을 견주어 "무엇이 어떻게 바뀌는지"(변경 목록)와 오류·경고를 만든다. 화면 미리보기와 서버 적용이 같은 함수를 쓴다 — 적용은 항상 서버가 DB를 다시 읽어 이 계획을 새로 만든다.
// 규칙(결정: docs/decisions/2026-12-10-settlement-excel-v2.md):
//  - 정산 시트: 행은 숨김 키 열로 찾는다. 키 없는 줄(새 줄)은 만들 수 없다. 빈 칸 = 변경 없음(입금만 예외: 빈 칸 = 미입금, 내보낼 때 "완료"/빈칸으로 쓰기 때문). 내보낸 뒤 주문이 바뀌어 없어진 줄은 오류가 아니라 경고로 건너뛴다.
//  - 사업자구분·입금은 고객 단위 값이라 그 고객의 모든 줄에 같은 값이 반복된다. 한 고객 안에서 값이 다르면 오류다.
//  - 금액 = 수량 × 단가(엑셀 수식). 직접 덮어쓴 금액이 우선하고, 수식이 다시 계산되지 않은 파일(금액이 그대로인데 수량·단가만 바뀜)은 수량 × 단가로 계산한다.
//  - 매입 시트: 장부 그대로다(빈 칸 = 빈 값). 키가 있으면 수정, 키 없는 줄은 새 매입(삭제는 정산 화면의 매입 장부에서 한다). 이미 반영된 새 줄은 다시 만들지 않는다(같은 파일을 다시 가져와도 안전).
//  - 오류가 하나라도 있으면 아무것도 적용하지 않는다.
// 정산 화면과 같은 규칙으로 칸을 고친다(sheet.ts의 editLineCells·editShippingCells, purchases.ts의 applyEntryCell을 그대로 쓴다).
import type { SalesRow } from './sales.ts'; // 상대 경로+.ts: 단위 테스트(node --test)가 @ 별칭을 못 푼다
import type { SalesLineFields } from './sales-edit.ts';
import { MAX_SHIPPING_AMOUNT, shippingLabel, shippingUnit, suggestAmount, type ShippingCard, type ShippingInput, type ShippingRow } from './shipping.ts';
import { buildGroups, editLineCells, editShippingCells, type SheetCol } from './sheet.ts';
import { applyEntryCell, entryAmount, purchaseEntryError, type EntryCol, type PurchaseEntry, type PurchaseEntryInput } from './purchases.ts';

// 시트 이름과 머리글(내보내기와 가져오기가 같이 쓴다). 가져올 때는 머리글 이름으로 열을 찾으므로 열 순서를 바꿔도 된다.
export const SHEET_MAIN = '정산';
export const SHEET_PURCHASES = '매입';
export const SHEET_INFO = '정보'; // 숨김: 정산일(B1). 다른 날짜 파일을 잘못 가져오는 것을 막는다
export const COL = {
  key: '키', // 숨김
  terminal: '터미널',
  customer: '고객명',
  kind: '구분',
  product: '품목', // 배송비 줄은 수단(버스·퀵·택배)
  order: '주문', // 주문 목록의 수량·단위(참고용)
  quantity: '수량', // 배송비 줄은 출고 박스 수
  unit: '단위',
  unitPrice: '단가', // 배송비 줄은 박스당 금액
  amount: '금액', // 수량 × 단가(수식)
  seller: '사업자구분',
  paid: '입금',
  memo: '메모', // 상품·배송비 줄의 메모
} as const;
export const PCOL = {
  key: '키', // 숨김
  product: '품목',
  supplier: '매입처',
  quantity: '수량',
  unitPrice: '단가',
  amount: '금액',
  memo: '메모',
} as const;
// 구분 열의 값: 상품 줄, 배송비 줄
export const KIND_LINE = '상품';
export const KIND_SHIPPING = '배송비';
export const PAID_TEXT = '완료'; // 입금 칸: 입금했으면 "완료", 아니면 빈칸
// 키 열의 접두사(행 종류를 알아보는 데 쓴다)
export const KEY_ITEM = 'item:';
export const KEY_SHIP = 'ship:';
export const KEY_ENTRY = 'entry:';

export const MAIN_HEADERS: string[] = [COL.key, COL.terminal, COL.customer, COL.kind, COL.product, COL.order, COL.quantity, COL.unit, COL.unitPrice, COL.amount, COL.seller, COL.paid, COL.memo];
export const PURCHASE_HEADERS: string[] = [PCOL.key, PCOL.product, PCOL.supplier, PCOL.quantity, PCOL.unitPrice, PCOL.amount, PCOL.memo];
export const MAIN_HEADER_ROW = 2; // 1행은 필터 합계 칸
export const PURCHASE_HEADER_ROW = 1;

// 파일에서 읽은 값(화면이 exceljs로 읽어 단순한 값으로 바꿔서 서버에 보낸다)
export type Cell = string | number | null;
export interface RawRow {
  row: number; // 엑셀 행 번호(오류 안내용)
  cells: Record<string, Cell>; // 머리글 이름 → 값
}
export interface ParsedWorkbook {
  date: string | null; // 정보 시트의 정산일
  main: RawRow[] | null; // 시트가 없으면 null(그 시트는 건너뛴다)
  purchases: RawRow[] | null;
}

// 지금 DB 값(서버가 날짜 하루치를 읽은 것)
export interface ImportContext {
  date: string;
  sales: SalesRow[]; // 실제로 쓰는 값(effective)과 줄에서 고친 값(own)이 모두 들어 있다
  shipping: { rows: ShippingRow[]; cards: ShippingCard[] } | null; // null = 배송비 테이블 없음(마이그레이션 전)
  sellers: { id: string; name: string }[];
  suppliers: { id: string; name: string }[];
  purchases: PurchaseEntry[] | null; // 오늘의 매입 장부. null = 장부 테이블 없음(0082 전)
  cardSettingsAvailable: boolean; // 고객 단위 사업자·입금 테이블(0064)이 있는지
}

export interface Diff {
  field: string;
  before: string;
  after: string;
}
export interface ImportIssue {
  sheet: string; // 시트 이름, 파일 전체 문제는 ''
  row: number | null;
  message: string;
}

// DB에 쓸 필드(보낸 것만 바꾼다)는 정산표의 저장과 같은 모양이다(sales-edit.ts의 SalesLineFields).
export type SalesFields = SalesLineFields;
export interface SalesChange {
  itemId: string;
  label: string;
  fields: SalesFields;
  diffs: Diff[];
}
export interface CardChange {
  cardId: string;
  label: string;
  sellerId?: string | null; // 보낸 항목만 바꾼다(null = 미지정)
  paid?: boolean;
  diffs: Diff[];
}
export interface ShippingChange {
  label: string;
  isNew: boolean; // 저장하지 않은 자동 산정 줄·새 줄을 이번에 처음 저장하는 것
  input: ShippingInput; // 바뀐 뒤의 전체 값
  diffs: Diff[];
}
export interface PurchaseChange {
  id: string | null; // null = 새 매입 줄
  label: string;
  input: PurchaseEntryInput; // 바뀐 뒤의 전체 값
  diffs: Diff[];
}
export interface ImportPlan {
  cards: CardChange[];
  sales: SalesChange[];
  shipping: ShippingChange[];
  purchases: PurchaseChange[];
  errors: ImportIssue[];
  warnings: ImportIssue[]; // 건너뛴 줄 등(적용을 막지 않는다)
  skippedSheets: string[]; // 파일에 없어서 건너뛴 시트
}

const MAX_SHEET_ROWS = 5000;

const isBlank = (c: Cell | undefined): boolean => c === null || c === undefined || (typeof c === 'string' && c.trim() === '');
const text = (c: Cell | undefined): string => (c === null || c === undefined ? '' : String(c).trim());
const won = (n: number | null): string => (n === null ? '(비어 있음)' : `${n.toLocaleString('ko-KR')}원`);
const same = (a: number | null, b: number | null) => (a === null || b === null ? a === b : Math.abs(a - b) < 1e-9);

// 숫자 칸: 숫자이거나 "1,000", "₩1,000", "1000원" 같은 글자. 아니면 null.
function parseNumber(c: Cell | undefined): number | null {
  if (typeof c === 'number') return Number.isFinite(c) ? c : null;
  if (typeof c !== 'string') return null;
  const cleaned = c.replace(/[₩,\s]/g, '').replace(/원$/, '');
  if (cleaned === '' || !/^-?\d+(\.\d+)?$/.test(cleaned)) return null;
  return Number(cleaned);
}

type Issues = ImportIssue[];
const issue = (issues: Issues, sheet: string, row: number, message: string) => issues.push({ sheet, row, message });

// 같은 키가 두 번 나오면 어느 값이 맞는지 알 수 없다.
function duplicateKeys(issues: Issues, sheet: string, rows: RawRow[]): Set<string> {
  const seen = new Map<string, number>();
  const dup = new Set<string>();
  for (const r of rows) {
    const k = text(r.cells[COL.key]);
    if (k === '') continue;
    if (seen.has(k)) {
      dup.add(k);
      issue(issues, sheet, r.row, `같은 키의 행이 ${seen.get(k)}행에도 있습니다`);
    } else seen.set(k, r.row);
  }
  return dup;
}

// 사업자구분 칸: "미지정"은 null, 사업자 관리에 있는 이름은 id, 모르는 이름은 undefined.
function resolveSeller(t: string, sellers: ImportContext['sellers']): string | null | undefined {
  if (t === '미지정') return null;
  return sellers.find((s) => s.name === t)?.id;
}
const sellerLabel = (id: string | null, sellers: ImportContext['sellers']) => (id === null ? '미지정' : (sellers.find((s) => s.id === id)?.name ?? '(알 수 없음)'));

// 입금 칸: "완료"·Y 등은 true, 빈칸·N 등은 false, 그 밖의 글자는 undefined(오류).
function parsePaid(c: Cell | undefined): boolean | undefined {
  const t = text(c).toUpperCase();
  if (t === '') return false;
  if (['완료', 'Y', 'YES', 'O', '예', 'TRUE'].includes(t)) return true;
  if (['N', 'NO', 'X', '아니오', '미입금', '미완료', 'FALSE'].includes(t)) return false;
  return undefined;
}

// ── 정산 시트 ──────────────────────────────────────────────────────────────

// 상품 줄에서 가져오는 칸: 머리글 → 정산 화면의 열(품목·터미널·고객명·주문은 참고용이라 읽지 않는다)
const LINE_CELLS: { col: SheetCol; header: string; label: string; numeric: boolean }[] = [
  { col: 'quantity', header: COL.quantity, label: '수량', numeric: true },
  { col: 'unit', header: COL.unit, label: '단위', numeric: false },
  { col: 'unitPrice', header: COL.unitPrice, label: '단가', numeric: true },
  { col: 'price', header: COL.amount, label: '금액', numeric: true },
  { col: 'memo', header: COL.memo, label: '메모', numeric: false },
];

// 줄의 "지금 값"(실제로 쓰는 값). 엑셀에는 이 값이 들어 있다.
function currentLineValue(row: SalesRow, col: SheetCol): number | string | null {
  switch (col) {
    case 'product': return row.product;
    case 'quantity': return row.quantity;
    case 'unit': return row.unit;
    case 'unitPrice': return row.unitPrice;
    case 'price': return row.price;
    default: return row.memo;
  }
}

// 한 고객(카드) 안의 사업자구분·입금 값이 줄마다 같은지 모으는 상자
interface CardVotes {
  customer: string;
  firstRow: number;
  sellers: Map<string, number>; // 값 → 처음 나온 행
  paids: Map<boolean, number>;
}

function planMain(ctx: ImportContext, rows: RawRow[], issues: Issues, warnings: Issues): { cards: CardChange[]; sales: SalesChange[]; shipping: ShippingChange[] } {
  const out = { cards: [] as CardChange[], sales: [] as SalesChange[], shipping: [] as ShippingChange[] };
  const sheet = SHEET_MAIN;
  const shippingRows = ctx.shipping?.rows ?? [];
  const groupByCard = new Map(buildGroups(ctx.sales, shippingRows).map((g) => [g.cardId, g]));
  const lineById = new Map(ctx.sales.map((s) => [s.itemId, s]));
  const shipByKey = new Map(shippingRows.map((s) => [s.key, s]));
  const dup = duplicateKeys(issues, sheet, rows);
  const votes = new Map<string, CardVotes>();

  // 고객 단위 값 한 표 던지기: 사업자구분이 비어 있으면 건너뛰고(변경 없음) 입금이 비어 있으면 미입금으로 센다.
  const vote = (cardId: string, customer: string, r: RawRow) => {
    let v = votes.get(cardId);
    if (!v) {
      v = { customer, firstRow: r.row, sellers: new Map(), paids: new Map() };
      votes.set(cardId, v);
    }
    const seller = text(r.cells[COL.seller]);
    if (seller !== '' && !v.sellers.has(seller)) v.sellers.set(seller, r.row);
    const paid = parsePaid(r.cells[COL.paid]);
    if (paid === undefined) issue(issues, sheet, r.row, `'${COL.paid}' 값이 올바르지 않습니다: ${text(r.cells[COL.paid])} ("${PAID_TEXT}" 또는 빈칸)`);
    else if (!v.paids.has(paid)) v.paids.set(paid, r.row);
  };

  for (const r of rows) {
    const key = text(r.cells[COL.key]);
    if (key !== '' && dup.has(key)) continue;

    // ── 상품 줄 ──
    if (key.startsWith(KEY_ITEM)) {
      const row = lineById.get(key.slice(KEY_ITEM.length));
      if (!row) {
        issue(warnings, sheet, r.row, '이 날짜의 판매내역에 없는 줄이라 건너뜁니다(내보낸 뒤 주문이 바뀌었거나 다른 파일입니다)');
        continue;
      }
      vote(row.cardId, row.customer, r);
      // 지금 값과 다른 칸만 모은다(빈 칸·같은 값은 건너뛴다). 단가표를 따르는 값이 들어 있는 칸을 그대로 두면 그대로 단가표를 따른다.
      const cells: [SheetCol, string][] = [];
      const diffs: Diff[] = [];
      for (const c of LINE_CELLS) {
        const raw = r.cells[c.header];
        if (isBlank(raw)) continue;
        const current = currentLineValue(row, c.col);
        if (c.numeric) {
          const n = parseNumber(raw);
          if (n !== null && same(n, current as number | null)) continue;
          cells.push([c.col, n === null ? text(raw) : String(n)]); // 숫자가 아닌 글자는 그대로 넘겨 편집 규칙이 오류를 만든다
          diffs.push({ field: c.label, before: current === null ? '(비어 있음)' : String(current), after: text(raw) });
        } else {
          if (text(raw) === String(current ?? '')) continue;
          cells.push([c.col, text(raw)]);
          diffs.push({ field: c.label, before: String(current ?? '') === '' ? '(비어 있음)' : String(current), after: text(raw) });
        }
      }
      if (cells.length === 0) continue;
      const edit = editLineCells(row, cells);
      if (edit !== null && 'error' in edit) {
        issue(issues, sheet, r.row, edit.error);
        continue;
      }
      if (edit !== null) out.sales.push({ itemId: row.itemId, label: `${row.customer} · ${row.product}`, fields: edit.fields, diffs });
      continue;
    }

    // ── 배송비 줄(기존) ──
    if (key.startsWith(KEY_SHIP)) {
      const shipKey = key.slice(KEY_SHIP.length);
      const base = shipByKey.get(shipKey);
      if (!base) {
        issue(warnings, sheet, r.row, '이 날짜의 배송비 줄에 없어 건너뜁니다(내보낸 뒤 주문이 바뀌었거나 다른 파일입니다)');
        continue;
      }
      vote(base.cardId, base.customer, r);
      const change = shippingChange(base, r, issues, sheet);
      if (change) out.shipping.push(change);
      continue;
    }

    // ── 키가 없는 줄: 엑셀로는 새 줄을 만들 수 없다(상품·고객은 주문 목록, 배송비는 정산 화면의 '＋ 배송비') ──
    if (key === '') {
      issue(issues, sheet, r.row, "키가 없는 줄은 가져올 수 없습니다. 새 배송비 줄은 정산 화면의 '＋ 배송비'로 넣고, 상품은 주문 목록에서 만들어집니다(내보낸 줄의 키 열을 지우지 마세요)");
      continue;
    }

    issue(issues, sheet, r.row, '키를 알아볼 수 없습니다(키 열을 고치지 마세요)');
  }

  // 고객 단위 값: 한 고객의 모든 줄이 같은 값이어야 한다.
  for (const [cardId, v] of votes) {
    const g = groupByCard.get(cardId);
    if (!g) continue;
    const change: CardChange = { cardId, label: g.customer, diffs: [] };
    if (v.sellers.size > 1) {
      issue(issues, sheet, v.firstRow, `같은 고객(${g.customer})의 줄마다 '사업자구분'이 다릅니다: ${[...v.sellers].map(([name, row]) => `${name}(${row}행)`).join(', ')}`);
    } else if (v.sellers.size === 1) {
      const [[name, row]] = [...v.sellers];
      const id = resolveSeller(name, ctx.sellers);
      if (id === undefined) issue(issues, sheet, row, `'사업자구분'이 사업자 관리에 없습니다: ${name}`);
      else if (id !== g.sellerId) {
        change.sellerId = id;
        change.diffs.push({ field: '사업자구분', before: sellerLabel(g.sellerId, ctx.sellers), after: sellerLabel(id, ctx.sellers) });
      }
    }
    if (v.paids.size > 1) {
      issue(issues, sheet, v.firstRow, `같은 고객(${g.customer})의 줄마다 '입금'이 다릅니다: ${[...v.paids].map(([paid, row]) => `${paid ? PAID_TEXT : '빈칸'}(${row}행)`).join(', ')}`);
    } else if (v.paids.size === 1) {
      const [[paid]] = [...v.paids];
      if (paid !== g.paid) {
        change.paid = paid;
        change.diffs.push({ field: '입금', before: g.paid ? PAID_TEXT : '미입금', after: paid ? PAID_TEXT : '미입금' });
      }
    }
    if (change.diffs.length === 0) continue;
    const rowOfCard = v.firstRow;
    if (!ctx.cardSettingsAvailable) issue(issues, sheet, rowOfCard, '고객 단위 사업자구분·입금 테이블이 아직 없습니다(마이그레이션 0064 적용 필요)');
    else out.cards.push(change);
  }
  return out;
}

// 배송비 줄 하나의 변경(수량 = 박스 수, 단가 = 박스당 금액, 금액 = 배송비). 화면과 같은 규칙(editShippingCells)을 쓴다.
// 금액 칸은 수식(수량 × 단가)이다: 적은 금액이 수식 결과면 자동, 다르면 직접 입력이고, 금액이 그대로인데 수량·단가만 바뀐 파일(수식이 다시 계산되지 않음)은 수량 × 단가로 계산한다.
// 자동 산정 줄은 값을 고쳤을 때만 저장한다(고치지 않으면 제안으로 남는다).
function shippingChange(base: ShippingRow, r: RawRow, issues: Issues, sheet: string): ShippingChange | null {
  const label = `${base.customer} · ${shippingLabel(base.method)}`;
  const cells: [SheetCol, string][] = [];
  const diffs: Diff[] = [];
  let boxes = base.boxes;
  const boxesCell = r.cells[COL.quantity];
  if (!isBlank(boxesCell)) {
    const n = parseNumber(boxesCell);
    if (n === null || !same(n, base.boxes)) {
      cells.push(['quantity', n === null ? text(boxesCell) : String(n)]);
      diffs.push({ field: '박스', before: String(base.boxes), after: text(boxesCell) });
    }
    if (n !== null && Number.isInteger(n) && n >= 0) boxes = n;
  }
  const memoCell = r.cells[COL.memo];
  if (!isBlank(memoCell) && text(memoCell) !== base.memo) {
    cells.push(['memo', text(memoCell)]);
    diffs.push({ field: '메모', before: base.memo === '' ? '(비어 있음)' : base.memo, after: text(memoCell) });
  }
  const unitCell = r.cells[COL.unitPrice];
  const amountCell = r.cells[COL.amount];
  let unit: number | null = null;
  if (!isBlank(unitCell)) {
    unit = parseNumber(unitCell);
    if (unit === null || !Number.isInteger(unit) || unit < 0 || unit > MAX_SHIPPING_AMOUNT) {
      issue(issues, sheet, r.row, `'${COL.unitPrice}' 값이 올바르지 않습니다: ${text(unitCell)} (0 이상의 정수로 입력하세요)`);
      return null;
    }
  }
  const calc = unit === null ? null : suggestAmount(unit, boxes);
  const currentUnit = shippingUnit(base);
  const unitChanged = unit !== null && !same(unit, currentUnit);
  let amount: number | null | undefined; // undefined = 금액을 정할 수 없음(변경 없음)
  if (isBlank(amountCell)) amount = calc ?? undefined;
  else {
    const n = parseNumber(amountCell);
    if (n === null) {
      cells.push(['price', text(amountCell)]); // 숫자가 아닌 글자는 그대로 넘겨 편집 규칙이 오류를 만든다
      diffs.push({ field: '금액', before: won(base.amount), after: text(amountCell) });
    } else {
      const stale = calc !== null && calc !== n && same(n, base.amount) && (boxes !== base.boxes || unitChanged);
      amount = stale ? calc : n;
    }
  }
  if (amount !== undefined && amount !== null && !same(amount, base.amount)) {
    cells.push(['price', String(amount)]);
    diffs.push({ field: '금액', before: won(base.amount), after: won(amount) });
  }
  if (unitChanged) diffs.push({ field: '단가', before: currentUnit === null ? '(비어 있음)' : won(currentUnit), after: won(unit) });
  if (cells.length === 0) return null;
  const edit = editShippingCells(base, cells);
  if (edit === null) return null;
  if ('error' in edit) {
    issue(issues, sheet, r.row, edit.error);
    return null;
  }
  const next = edit.next;
  return {
    label,
    isNew: !base.saved,
    input: { cardId: next.cardId, method: next.method, boxes: next.boxes, amount: next.amount ?? 0, sellerId: next.sellerId, paid: next.paid, memo: next.memo || null },
    diffs,
  };
}

// ── 매입 시트 ──────────────────────────────────────────────────────────────

// 매입 시트의 칸: 머리글 → 장부 열. 순서대로 적용한다(수량·단가를 먼저 반영해야 금액이 자동인지 알 수 있다).
const ENTRY_CELLS: { col: EntryCol; header: string; label: string }[] = [
  { col: 'product', header: PCOL.product, label: '품목' },
  { col: 'supplier', header: PCOL.supplier, label: '매입처' },
  { col: 'quantity', header: PCOL.quantity, label: '수량' },
  { col: 'unitPrice', header: PCOL.unitPrice, label: '단가' },
  { col: 'amount', header: PCOL.amount, label: '금액' },
  { col: 'memo', header: PCOL.memo, label: '메모' },
];

const entryValue = (e: PurchaseEntry, col: EntryCol, suppliers: ImportContext['suppliers']): string => {
  switch (col) {
    case 'product': return e.product;
    case 'supplier': return suppliers.find((s) => s.id === e.supplierId)?.name ?? '';
    case 'quantity': return String(e.quantity);
    case 'unitPrice': return e.unitPrice === null ? '' : String(e.unitPrice);
    case 'amount': return String(entryAmount(e) ?? '');
    default: return e.memo;
  }
};

const entrySignature = (e: Pick<PurchaseEntry, 'product' | 'supplierId' | 'quantity' | 'unitPrice' | 'amount' | 'memo'>) =>
  JSON.stringify([e.product, e.supplierId, e.quantity, e.unitPrice, entryAmount(e), e.memo]);

function planPurchases(ctx: ImportContext, rows: RawRow[], issues: Issues, warnings: Issues): { changes: PurchaseChange[] } {
  const out = { changes: [] as PurchaseChange[] };
  const sheet = SHEET_PURCHASES;
  if (rows.length === 0) return out;
  if (!ctx.purchases) {
    issue(issues, sheet, 0, '매입 장부 테이블이 아직 없습니다(마이그레이션 0082 적용 필요)');
    return out;
  }
  const entryById = new Map(ctx.purchases.map((e) => [e.id, e]));
  const dup = duplicateKeys(issues, sheet, rows.map((r) => ({ row: r.row, cells: { [COL.key]: r.cells[PCOL.key] } })));
  const referenced = new Set<string>(); // 파일에 키로 나온 장부 줄
  const newRows: { row: number; change: PurchaseChange; sig: string }[] = [];

  const toInput = (e: PurchaseEntry): PurchaseEntryInput => ({ id: e.id || null, product: e.product, supplierId: e.supplierId, quantity: e.quantity, unitPrice: e.unitPrice, amount: e.amount, memo: e.memo });

  for (const r of rows) {
    const key = text(r.cells[PCOL.key]);
    if (key !== '' && dup.has(key)) continue;
    if (key !== '' && !key.startsWith(KEY_ENTRY)) {
      issue(issues, sheet, r.row, '키를 알아볼 수 없습니다(키 열을 고치지 마세요)');
      continue;
    }

    // ── 기존 줄: 수정 ──
    if (key !== '') {
      const entry = entryById.get(key.slice(KEY_ENTRY.length));
      if (!entry) {
        issue(warnings, sheet, r.row, `이미 지워졌거나 없는 매입 줄이라 건너뜁니다: ${text(r.cells[PCOL.product])}`);
        continue;
      }
      referenced.add(entry.id);
      const label = `${entry.product} · ${ctx.suppliers.find((s) => s.id === entry.supplierId)?.name ?? '매입처 미지정'}`;
      let current = entry;
      const diffs: Diff[] = [];
      let failed = false;
      for (const c of ENTRY_CELLS) {
        if (c.col === 'product') continue; // 품목은 회색(참고) 칸이라 고쳐도 반영하지 않는다
        let raw = text(r.cells[c.header]);
        if (c.col === 'amount') {
          // 수식이 다시 계산되지 않은 파일: 금액이 지금 계산값 그대로이고 자동(직접 적은 금액이 없음)이면 단가·수량이 바뀌어도 자동으로 둔다.
          const n = parseNumber(r.cells[c.header]);
          if (entry.amount === null && n !== null && n === entryAmount(entry)) raw = String(entryAmount(current) ?? '');
        }
        const before = entryValue(current, c.col, ctx.suppliers);
        const result = applyEntryCell(current, c.col, raw, ctx.suppliers);
        if (result === null) continue;
        if ('error' in result) {
          issue(issues, sheet, r.row, result.error);
          failed = true;
          break;
        }
        current = result.next;
        diffs.push({ field: c.label, before: before === '' ? '(비어 있음)' : before, after: raw === '' ? '(비어 있음)' : raw });
      }
      if (failed || diffs.length === 0) continue;
      const input = toInput(current);
      const problem = purchaseEntryError(input);
      if (problem) {
        issue(issues, sheet, r.row, problem);
        continue;
      }
      out.changes.push({ id: entry.id, label, input, diffs });
      continue;
    }

    // ── 키 없는 줄: 새 매입(적은 칸이 하나라도 있을 때) ──
    // 미리 채워 둔 품목(회색)만 있고 나머지가 비어 있으면 매입을 적지 않은 줄이다.
    if (ENTRY_CELLS.every((c) => c.col === 'product' || isBlank(r.cells[c.header]))) continue;
    if (isBlank(r.cells[PCOL.quantity])) {
      issue(issues, sheet, r.row, `매입 줄은 '${PCOL.quantity}'을 적어야 합니다: ${text(r.cells[PCOL.product])}`);
      continue;
    }
    let current: PurchaseEntry = { id: '', orderDate: ctx.date, product: '', supplierId: null, quantity: 1, unitPrice: null, amount: null, memo: '' };
    const diffs: Diff[] = [];
    let failed = false;
    for (const c of ENTRY_CELLS) {
      const raw = text(r.cells[c.header]);
      if (raw === '' && c.col !== 'product') continue;
      const result = applyEntryCell(current, c.col, raw, ctx.suppliers);
      if (c.col === 'quantity' && result === null) {
        diffs.push({ field: c.label, before: '(새 줄)', after: raw });
        continue;
      }
      if (result === null) continue;
      if ('error' in result) {
        issue(issues, sheet, r.row, result.error);
        failed = true;
        break;
      }
      current = result.next;
      diffs.push({ field: c.label, before: '(새 줄)', after: raw });
    }
    if (failed) continue;
    const input = toInput(current);
    const problem = purchaseEntryError(input);
    if (problem) {
      issue(issues, sheet, r.row, problem);
      continue;
    }
    newRows.push({ row: r.row, change: { id: null, label: `${current.product} · ${ctx.suppliers.find((s) => s.id === current.supplierId)?.name ?? '매입처 미지정'}`, input, diffs }, sig: entrySignature(current) });
  }

  // 같은 값의 새 줄은 이미 장부에 있는 만큼(파일에 키로 나오지 않은 줄 중) 이미 반영된 것으로 보고 건너뛴다 — 같은 파일을 다시 가져와도 줄이 두 번 생기지 않는다.
  const existing = new Map<string, number>();
  for (const e of ctx.purchases) if (!referenced.has(e.id)) existing.set(entrySignature(e), (existing.get(entrySignature(e)) ?? 0) + 1);
  let skipped = 0;
  for (const n of newRows) {
    const left = existing.get(n.sig) ?? 0;
    if (left > 0) {
      existing.set(n.sig, left - 1);
      skipped += 1;
      continue;
    }
    out.changes.push(n.change);
  }
  if (skipped > 0) issue(warnings, sheet, 0, `이미 장부에 같은 값의 줄이 있어 새 매입 ${skipped}줄은 다시 만들지 않습니다(같은 파일을 다시 가져온 경우입니다)`);
  return out;
}

export function planImport(ctx: ImportContext, workbook: ParsedWorkbook): ImportPlan {
  const issues: Issues = [];
  const warnings: Issues = [];
  const plan: ImportPlan = { cards: [], sales: [], shipping: [], purchases: [], errors: issues, warnings, skippedSheets: [] };
  if (workbook.date === null) {
    issue(issues, '', 0, "이 화면에서 내보낸 파일이 아닙니다('정보' 시트의 정산일을 찾지 못했습니다)");
    return plan;
  }
  if (workbook.date !== ctx.date) {
    issue(issues, '', 0, `다른 날짜의 파일입니다: 파일은 ${workbook.date}, 지금 화면은 ${ctx.date}입니다. 해당 날짜 화면에서 가져오세요`);
    return plan;
  }
  for (const [name, rows] of [[SHEET_MAIN, workbook.main], [SHEET_PURCHASES, workbook.purchases]] as const) {
    if (rows !== null && rows.length > MAX_SHEET_ROWS) {
      issue(issues, name, 0, `행이 너무 많습니다(${rows.length}행, 최대 ${MAX_SHEET_ROWS.toLocaleString('ko-KR')}행)`);
      return plan;
    }
  }
  if (workbook.main === null) plan.skippedSheets.push(SHEET_MAIN);
  else Object.assign(plan, planMain(ctx, workbook.main, issues, warnings));
  if (workbook.purchases === null) plan.skippedSheets.push(SHEET_PURCHASES);
  else {
    const p = planPurchases(ctx, workbook.purchases, issues, warnings);
    plan.purchases = p.changes;
  }
  return plan;
}

export const planChangeCount = (plan: ImportPlan): number => plan.cards.length + plan.sales.length + plan.shipping.length + plan.purchases.length;
