// 계량 기록 저장·불러오기에 쓰는 순수 규칙: 저장할 무게 검사, DB 줄 → 화면 기록, 저장 대상 판단.
// 화면·DB 없이 돌아가는 순수 함수만 둔다(테스트: src/lib/weighing-store.test.ts).
import type { LabelJob } from './print-queue';
import type { WeighRecord } from './session';

export const MAX_SAVE_GRAMS = 99_999; // 직접 입력 숫자 패드와 같은 상한(weighings.grams 제약과도 같다)
export const MAX_BOX_NO = 999;
export const MAX_PIECES = 999;

// 저장할 무게가 맞는 값인지. 맞으면 null, 아니면 화면에 보일 문장.
export function checkGrams(grams: unknown): string | null {
  if (typeof grams !== 'number' || !Number.isInteger(grams)) return '무게는 정수 g으로 적어 주세요.';
  if (grams < 1 || grams > MAX_SAVE_GRAMS) return `무게는 1~${MAX_SAVE_GRAMS.toLocaleString('ko-KR')}g 사이여야 해요.`;
  return null;
}

export function checkBoxNo(boxNo: unknown): string | null {
  if (typeof boxNo !== 'number' || !Number.isInteger(boxNo) || boxNo < 0 || boxNo > MAX_BOX_NO) return '박스 번호가 맞지 않아요.';
  return null;
}

// 바구니째 잰 마리 수: 없음(null)이거나 1~999의 정수.
export function checkPieces(pieces: unknown): string | null {
  if (pieces === null) return null;
  if (typeof pieces !== 'number' || !Number.isInteger(pieces) || pieces < 1 || pieces > MAX_PIECES) return `마리 수는 1~${MAX_PIECES}마리 사이여야 해요.`;
  return null;
}

// 잰 마리 수: 없음(null, 무게 주문)이거나 0보다 크고 999 이하. 박스가 둘이면 7마리를 3.5마리씩으로 셀 수 있어 정수가 아닐 수 있다.
export function checkFish(fish: unknown): string | null {
  if (fish === null) return null;
  if (typeof fish !== 'number' || !Number.isFinite(fish) || fish <= 0 || fish > MAX_PIECES) return '잰 마리 수가 맞지 않아요.';
  return null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);

// weighings 표에서 읽은 줄(되돌린 줄은 읽을 때 이미 뺀다).
export interface WeighingRow {
  id: string;
  order_item_id: string | null;
  grams: number;
  box_no: number;
  manual: boolean;
  pieces: number | null;
  fish_count: number | null;
  closes_line: boolean;
  product_name: string;
  customer_name: string;
  created_at: string;
  edited_at: string | null; // 옮기거나 맞바꾼 시각
  label_printed_at: string | null; // 비어 있으면 라벨이 프린터로 나간 적이 없다
}

// 오늘 읽은 기록을 화면 기록으로 바꾼다. 주문이 취소되거나 지워진 기록도 함께 돌려준다(화면이 "남은 것"으로 보여 준다).
export const recordsFromRows = (rows: WeighingRow[]): WeighRecord[] =>
  rows.map((row) => ({
    id: row.id,
    itemId: row.order_item_id ?? '',
    product: row.product_name.trim(),
    customer: row.customer_name,
    grams: row.grams,
    boxNo: row.box_no,
    manual: row.manual,
    pieces: row.pieces,
    fish: row.fish_count === null ? null : Number(row.fish_count),
    closes: row.closes_line,
    at: Date.parse(row.created_at),
    edited: row.edited_at !== null,
  }));

// 저장은 됐는데 라벨이 안 나간 기록(프린터가 꺼져 있었거나 화면을 닫았을 때)을 다시 뽑을 수 있게 라벨 한 장 값으로 바꾼다.
export function unprintedJobs(rows: WeighingRow[], knownItemIds: Set<string>): LabelJob[] {
  const jobs: LabelJob[] = [];
  for (const row of rows) {
    if (row.label_printed_at !== null || row.pieces !== null || !row.order_item_id || !knownItemIds.has(row.order_item_id)) continue; // 바구니째 기록(마리 수가 있는 줄)은 라벨이 없다
    const measuredAt = Date.parse(row.created_at);
    if (Number.isNaN(measuredAt)) continue;
    jobs.push({ id: row.id, product: row.product_name, grams: row.grams, measuredAt });
  }
  return jobs;
}

// 어떤 무게를 서버에 저장하나: 오늘 주문 화면에서, 실제 저울이나 손으로 넣은 무게만(가짜 저울 값은 시험이라 저장하지 않는다).
export const shouldPersist = (live: boolean, real: boolean): boolean => live && real;
