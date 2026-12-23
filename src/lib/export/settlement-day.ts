// 정산 하루치 엑셀을 만들고 읽는다(브라우저 전용 — exceljs는 크므로 필요할 때만 불러온다). 시트는 둘이다:
//  · 정산: 판매 + 배송비 + 고객을 한 줄씩 펼친 평면 표(한 줄 = 상품 한 줄 또는 배송비 한 줄). 필터를 걸기 쉽게 고객·구분이 모든 줄에 반복된다.
//  · 매입: 그날의 매입 장부(한 줄 = 한 번의 매입). 새 줄·수정·삭제를 가져올 수 있다.
// 내보낸 파일의 노란 칸을 고쳐서 다시 가져오면 일괄 수정된다. 변경 규칙과 검증은 src/lib/settlement/excel-import.ts가 한다. 결정: docs/decisions/2026-12-10-settlement-excel-v2.md.
import type { CellValue, Worksheet } from 'exceljs';
import type { SalesRow } from '../settlement/sales.ts'; // 상대 경로+.ts: 단위 테스트(node --test)가 @ 별칭을 못 푼다
import { amountOf } from '../settlement/pricing.ts';
import { shippingLabel, shippingUnit, suggestAmount, type ShippingRow } from '../settlement/shipping.ts';
import { weighedOrderCell } from '../settlement/weighed.ts';
import { buildGroups } from '../settlement/sheet.ts';
import { entryAmount, type PurchaseEntry } from '../settlement/purchases.ts';
import { COL, KEY_ENTRY, KEY_ITEM, KEY_SHIP, KIND_LINE, KIND_SHIPPING, MAIN_HEADERS, MAIN_HEADER_ROW, PAID_TEXT, PCOL, PURCHASE_HEADERS, PURCHASE_HEADER_ROW, SHEET_INFO, SHEET_MAIN, SHEET_PURCHASES, type Cell, type ParsedWorkbook, type RawRow } from '../settlement/excel-import.ts';

export interface DayWorkbookInput {
  date: string;
  sales: SalesRow[]; // 실제로 쓰는 값(단가표를 따르는 값 포함)
  shipping: ShippingRow[] | null; // null = 배송비 테이블 없음(마이그레이션 전)
  sellers: { id: string; name: string }[];
  suppliers: { id: string; name: string }[];
  purchases: PurchaseEntry[] | null; // 오늘의 매입 장부. null = 장부 테이블 없음(0082 전)
}

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const BLANK_PURCHASE_ROWS = 10; // 매입 시트 맨 아래에 새 매입을 적을 빈 줄 수(같은 품목을 여러 매입처에서 살 때 줄을 늘린다)
const LIST_LIMIT = 250; // 엑셀 선택 목록(인라인)의 글자 수 한계는 255자

const thin = { style: 'thin' as const, color: { argb: 'FFA6A6A6' } };
const border = { top: thin, left: thin, bottom: thin, right: thin };
const EDIT_FILL = { type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: 'FFFFF8D6' } }; // 고칠 수 있는 칸
const READ_FILL = { type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: 'FFF1F1F1' } }; // 참고용(고쳐도 반영되지 않음)
const HEAD_FILL = { type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: 'FF9DC3E6' } };
const WON = '#,##0';

interface ColumnSpec {
  header: string;
  width: number;
  edit?: boolean; // 고칠 수 있는 칸(노란색)
  numFmt?: string;
  hidden?: boolean;
}

type Value = CellValue | boolean;

// 머리글 줄·열 너비·칸 색을 입히고 데이터 행을 넣는다(머리글 아래 첫 행 = headerRow + 1). 맨 끝에 빈 줄을 덧붙일 수 있다.
function fillSheet(sheet: Worksheet, specs: ColumnSpec[], headerRow: number, rows: Value[][], blankRows = 0) {
  specs.forEach((s, c) => {
    const column = sheet.getColumn(c + 1);
    column.width = s.width;
    column.hidden = s.hidden === true;
  });
  const head = sheet.getRow(headerRow);
  head.height = 20;
  specs.forEach((s, c) => {
    const cell = head.getCell(c + 1);
    cell.value = s.header;
    cell.font = { bold: true, size: 11 };
    cell.fill = HEAD_FILL;
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
    cell.border = border;
  });
  sheet.views = [{ state: 'frozen', ySplit: headerRow }];
  const total = rows.length + blankRows;
  for (let i = 0; i < total; i++) {
    const row = sheet.getRow(headerRow + 1 + i);
    specs.forEach((s, c) => {
      const cell = row.getCell(c + 1);
      cell.value = i < rows.length ? rows[i][c] : null;
      cell.border = border;
      cell.alignment = { vertical: 'middle' };
      cell.fill = s.edit ? EDIT_FILL : READ_FILL;
      if (s.numFmt) cell.numFmt = s.numFmt;
    });
  }
  sheet.autoFilter = { from: { row: headerRow, column: 1 }, to: { row: headerRow, column: specs.length } };
}

const letter = (headers: string[], name: string): string => String.fromCharCode(65 + headers.indexOf(name)); // 열은 26개 미만

// 금액 칸: 수량 × 단가 수식. 금액을 직접 덮어쓰면 그 값이 우선한다(가져올 때 수식 결과와 같으면 자동, 다르면 직접 입력으로 읽는다).
const amountFormula = (qty: string, unit: string, r: number) => `IF(AND(ISNUMBER(${qty}${r}),ISNUMBER(${unit}${r})),ROUND(${qty}${r}*${unit}${r},0),"")`;
const formulaCell = (qty: string, unit: string, r: number, result: number | null): Value => ({ formula: amountFormula(qty, unit, r), result: result ?? '' });

// 선택 목록(인라인). 글자 수 한계를 넘거나 쉼표가 들어간 이름이 있으면 목록을 걸지 않는다(가져올 때 이름을 다시 확인한다).
function inlineList(values: string[]): string | null {
  if (values.some((v) => v.includes(',') || v.includes('"'))) return null;
  const joined = values.join(',');
  return joined.length > 0 && joined.length <= LIST_LIMIT ? `"${joined}"` : null;
}

export async function buildSettlementDayWorkbook(input: DayWorkbookInput): Promise<Blob> {
  const ExcelJS = (await import('exceljs')).default;
  const workbook = new ExcelJS.Workbook();
  const sellerLabel = (id: string | null) => (id === null ? '미지정' : (input.sellers.find((s) => s.id === id)?.name ?? '미지정'));
  const sellerList = inlineList(['미지정', ...input.sellers.map((s) => s.name)]);

  // ── 정산 시트 ──
  const groups = buildGroups(input.sales, input.shipping ?? []);
  const rows: Value[][] = [];
  const shipRows = new Set<number>(); // rows 안의 배송비 줄 위치(단위 칸을 회색으로 둔다)
  const H = MAIN_HEADERS;
  const [cQty, cUnit, cPrice] = [letter(H, COL.quantity), letter(H, COL.unitPrice), letter(H, COL.amount)];
  const first = MAIN_HEADER_ROW + 1;
  let sum = 0;
  for (const g of groups) {
    const customerCells = [sellerLabel(g.sellerId), g.paid ? PAID_TEXT : null];
    for (const l of g.lines) {
      const r = first + rows.length;
      const auto = (l.unitPrice !== null && l.price === amountOf(l.unitPrice, l.quantity)) || (l.unitPrice === null && l.price === null);
      sum += l.price ?? 0;
      rows.push([`${KEY_ITEM}${l.itemId}`, g.terminal, g.customer, KIND_LINE, l.product, weighedOrderCell(l), l.quantity, l.unit, l.unitPrice, auto ? formulaCell(cQty, cUnit, r, l.price) : l.price, ...customerCells, l.memo || null]);
    }
    for (const s of g.shipping) {
      const r = first + rows.length;
      const unit = shippingUnit(s);
      const auto = s.amount === null || (unit !== null && s.amount === suggestAmount(unit, s.boxes));
      sum += s.amount ?? 0;
      shipRows.add(rows.length);
      rows.push([`${KEY_SHIP}${s.key}`, g.terminal, g.customer, KIND_SHIPPING, shippingLabel(s.method), null, s.boxes, '박스', unit, auto ? formulaCell(cQty, cUnit, r, s.amount) : s.amount, ...customerCells, s.memo || null]);
    }
  }
  const last = Math.max(first, first + rows.length - 1);
  const main = workbook.addWorksheet(SHEET_MAIN);
  const mainSpecs: ColumnSpec[] = [
    { header: COL.key, width: 14, hidden: true },
    { header: COL.terminal, width: 12 },
    { header: COL.customer, width: 22 },
    { header: COL.kind, width: 8 },
    { header: COL.product, width: 18 },
    { header: COL.order, width: 22 },
    { header: COL.quantity, width: 9, edit: true, numFmt: '#,##0.##' },
    { header: COL.unit, width: 7, edit: true },
    { header: COL.unitPrice, width: 11, edit: true, numFmt: WON },
    { header: COL.amount, width: 13, edit: true, numFmt: WON },
    { header: COL.seller, width: 13, edit: true },
    { header: COL.paid, width: 7, edit: true },
    { header: COL.memo, width: 24, edit: true },
  ];
  fillSheet(main, mainSpecs, MAIN_HEADER_ROW, rows);
  const col = (name: string) => H.indexOf(name) + 1;
  for (const i of shipRows) main.getCell(first + i, col(COL.unit)).fill = READ_FILL; // 배송비 줄의 단위는 항상 박스

  // 필터 합계(1행): 필터로 걸러낸 줄은 빼고 보이는 줄의 금액만 더한다.
  const label = main.getCell(1, col(COL.unitPrice));
  label.value = '필터로 걸러진 금액 합계';
  label.font = { bold: true };
  label.alignment = { horizontal: 'right' };
  const total = main.getCell(1, col(COL.amount));
  total.value = { formula: `SUBTOTAL(109,${cPrice}${first}:${cPrice}${last})`, result: sum };
  total.font = { bold: true };
  total.numFmt = WON;
  main.getRow(1).height = 20;

  // 선택 목록: 사업자구분(사업자 관리의 이름), 입금(완료)
  for (let r = first; r <= last; r++) {
    if (sellerList) main.getCell(r, col(COL.seller)).dataValidation = { type: 'list', allowBlank: true, formulae: [sellerList], showErrorMessage: true, errorTitle: '목록에서 고르세요', error: '사업자 관리에 있는 사업자구분만 쓸 수 있습니다.' };
    main.getCell(r, col(COL.paid)).dataValidation = { type: 'list', allowBlank: true, formulae: [`"${PAID_TEXT}"`], showErrorMessage: true, errorTitle: '입금', error: `입금한 고객은 "${PAID_TEXT}"로 적고, 아니면 비워 두세요.` };
  }

  // ── 매입 시트(0082 전이면 뺀다) ──
  if (input.purchases) {
    const P = PURCHASE_HEADERS;
    const [pQty, pUnit] = [letter(P, PCOL.quantity), letter(P, PCOL.unitPrice)];
    const pFirst = PURCHASE_HEADER_ROW + 1;
    const entries = input.purchases.map((e, i): Value[] => {
      const r = pFirst + i;
      return [`${KEY_ENTRY}${e.id}`, e.product, input.suppliers.find((s) => s.id === e.supplierId)?.name ?? null, e.quantity, e.unitPrice, e.amount === null ? formulaCell(pQty, pUnit, r, entryAmount(e)) : e.amount, e.memo || null];
    });
    // 그날 주문에 나온 품목 중 아직 매입을 적지 않은 품목은 줄을 미리 만들어 둔다(품목은 회색, 키 없음). 매입처·수량·단가를 적으면 새 매입이 된다.
    const bought = new Set(input.purchases.map((e) => e.product));
    const products = [...new Set(input.sales.map((l) => l.product))].filter((p) => !bought.has(p)).sort((a, b) => a.localeCompare(b, 'ko'));
    products.forEach((product) => entries.push([null, product, null, null, null, formulaCell(pQty, pUnit, pFirst + entries.length, null), null]));
    const sheet = workbook.addWorksheet(SHEET_PURCHASES);
    fillSheet(
      sheet,
      [
        { header: PCOL.key, width: 14, hidden: true },
        { header: PCOL.product, width: 20 },
        { header: PCOL.supplier, width: 18, edit: true },
        { header: PCOL.quantity, width: 10, edit: true, numFmt: '#,##0.##' },
        { header: PCOL.unitPrice, width: 12, edit: true, numFmt: WON },
        { header: PCOL.amount, width: 14, edit: true, numFmt: WON },
        { header: PCOL.memo, width: 24, edit: true },
      ],
      PURCHASE_HEADER_ROW,
      entries,
      BLANK_PURCHASE_ROWS,
    );
    const supplierList = inlineList(input.suppliers.map((s) => s.name));
    const productList = inlineList([...new Set(input.sales.map((l) => l.product))].sort((a, b) => a.localeCompare(b, 'ko')));
    for (let i = 0; i < entries.length + BLANK_PURCHASE_ROWS; i++) {
      const r = pFirst + i;
      if (i >= entries.length) {
        const product = sheet.getCell(r, P.indexOf(PCOL.product) + 1);
        product.fill = EDIT_FILL; // 맨 아래 빈 줄의 품목은 직접 적거나 목록에서 고른다
        if (productList) product.dataValidation = { type: 'list', allowBlank: true, formulae: [productList] }; // 목록에 없는 품목도 적을 수 있다(경고 없음)
        sheet.getCell(r, P.indexOf(PCOL.amount) + 1).value = formulaCell(pQty, pUnit, r, null);
      }
      if (supplierList) sheet.getCell(r, P.indexOf(PCOL.supplier) + 1).dataValidation = { type: 'list', allowBlank: true, formulae: [supplierList], showErrorMessage: true, errorTitle: '목록에서 고르세요', error: '상품 관리의 매입처만 쓸 수 있습니다.' };
    }
  }

  // 안내(보이는 시트)
  const guide = workbook.addWorksheet('안내');
  guide.getColumn(1).width = 110;
  [
    `정산 ${input.date} — 이 파일을 고쳐서 정산 화면의 "엑셀 가져오기"로 다시 올리면 일괄 수정됩니다.`,
    '',
    '· 정산 시트: 한 줄 = 상품 한 줄 또는 배송비 한 줄입니다. 터미널·고객명·구분·품목·주문(회색)은 참고용이라 고쳐도 반영되지 않습니다. 필터를 걸어 고객별·구분별로 볼 수 있습니다.',
    '· 노란 칸(수량·단위·단가·금액·사업자구분·입금)만 고치세요. 금액은 수량 × 단가 수식입니다. 금액을 직접 적으면 그 값이 우선합니다.',
    '· 배송비 줄: 수량 = 출고 박스 수, 단가 = 박스당 금액입니다. 버스는 터미널 단가가 미리 들어 있고, 퀵은 거리마다 달라서 단가(또는 금액)를 직접 적습니다(퀵을 쓰는 고객사만 줄이 미리 있습니다).',
    '· 사업자구분·입금은 고객 단위라 그 고객의 모든 줄에 같은 값을 적습니다. 한 고객 안에서 값이 다르면 가져오기가 거부됩니다. 입금은 "완료" 또는 빈칸입니다.',
    '· 칸을 비우면 "변경 없음"입니다(입금만 빈칸 = 미입금). 메모를 지우려면 정산 화면에서 지우세요. 엑셀에서 행을 지워도 삭제되지 않습니다.',
    '· 정산 시트의 줄은 모두 주문 목록에서 만들어집니다(줄을 새로 넣을 수 없습니다). 배송비 줄을 더 넣으려면 정산 화면의 "＋ 배송비"를 쓰세요.',
    '· 매입 시트: 한 줄 = 한 번의 매입입니다. 그날 주문에 나온 품목마다 줄이 미리 있으니(품목은 회색) 매입처·수량·단가를 적으면 새 매입이 되고, 같은 품목을 여러 곳에서 샀으면 맨 아래 빈 줄에 품목을 골라 한 줄 더 적습니다. 이미 있는 매입 줄을 고치면 수정입니다. 칸을 비우면 빈 값으로 저장됩니다. 매입 줄 삭제는 정산 화면의 매입 장부에서 합니다(엑셀에서 행을 지워도 삭제되지 않습니다).',
    '· 숨겨진 "키" 열을 지우거나 바꾸지 마세요(행을 찾는 데 씁니다).',
    '· 가져오기 전에 변경 목록을 미리 보여 드립니다. 오류가 하나라도 있으면 아무것도 저장하지 않습니다. 다른 날짜 파일은 가져올 수 없습니다.',
  ].forEach((line, i) => {
    const cell = guide.getCell(i + 1, 1);
    cell.value = line;
    cell.alignment = { wrapText: true, vertical: 'top' };
    if (i === 0) cell.font = { bold: true, size: 12 };
  });

  // 정보(숨김): 어느 날짜 파일인지
  const info = workbook.addWorksheet(SHEET_INFO, { state: 'hidden' });
  info.getCell('A1').value = '정산일';
  info.getCell('B1').value = input.date;

  const buffer = await workbook.xlsx.writeBuffer();
  return new Blob([buffer], { type: XLSX_TYPE });
}

// ── 읽기 ─────────────────────────────────────────────────────────────

function toCell(v: CellValue | undefined): Cell {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string') return v;
  if (typeof v === 'boolean') return v ? 'Y' : 'N';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') {
    if ('result' in v && v.result !== undefined) return toCell(v.result as CellValue); // 수식은 계산된 값을 읽는다
    if ('richText' in v) return v.richText.map((t) => t.text).join('');
    if ('text' in v && typeof v.text === 'string') return v.text; // 하이퍼링크
    if ('error' in v) return String(v.error);
  }
  return null;
}

function readSheet(sheet: Worksheet | undefined, headers: string[], headerRow: number): RawRow[] | null {
  if (!sheet) return null;
  const columnOf = new Map<string, number>();
  sheet.getRow(headerRow).eachCell((cell, col) => {
    const name = String(toCell(cell.value) ?? '').trim();
    if (headers.includes(name)) columnOf.set(name, col);
  });
  const rows: RawRow[] = [];
  for (let n = headerRow + 1; n <= sheet.rowCount; n++) {
    const row = sheet.getRow(n);
    const cells: Record<string, Cell> = {};
    let any = false;
    for (const [name, col] of columnOf) {
      const value = toCell(row.getCell(col).value);
      cells[name] = value;
      if (value !== null && String(value).trim() !== '') any = true;
    }
    if (any) rows.push({ row: n, cells }); // 완전히 빈 줄은 건너뛴다
  }
  return rows;
}

export async function parseSettlementDayWorkbook(buffer: ArrayBuffer): Promise<ParsedWorkbook> {
  const ExcelJS = (await import('exceljs')).default;
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  const dateValue = toCell(workbook.getWorksheet(SHEET_INFO)?.getCell('B1').value);
  const date = typeof dateValue === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateValue.trim()) ? dateValue.trim() : null;
  return {
    date,
    main: readSheet(workbook.getWorksheet(SHEET_MAIN), MAIN_HEADERS, MAIN_HEADER_ROW),
    purchases: readSheet(workbook.getWorksheet(SHEET_PURCHASES), PURCHASE_HEADERS, PURCHASE_HEADER_ROW),
  };
}
