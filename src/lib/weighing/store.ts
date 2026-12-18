// 계량 기록 저장·불러오기에 쓰는 순수 규칙: 저장할 무게 검사, DB 줄 → 화면 기록, 저장 대상 판단.
// 화면·DB 없이 돌아가는 순수 함수만 둔다(테스트: src/lib/weighing-store.test.ts).
import type { WeighRecord } from './session';

export const MAX_SAVE_GRAMS = 99_999; // 직접 입력 숫자 패드와 같은 상한(weighings.grams 제약과도 같다)
export const MAX_BOX_NO = 999;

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

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);

// weighings 표에서 읽은 줄(되돌린 줄은 읽을 때 이미 뺀다).
export interface WeighingRow {
  id: string;
  order_item_id: string | null;
  grams: number;
  box_no: number;
  manual: boolean;
}

// 오늘 읽은 기록을 화면 기록으로 바꾼다. 주문 줄이 사라졌거나 취소돼 오늘 목록에 없는 줄은 뺀다(그 기록은 "남은 것"으로 다룬다: 다음 PR).
export function recordsFromRows(rows: WeighingRow[], knownItemIds: Set<string>): WeighRecord[] {
  const records: WeighRecord[] = [];
  for (const row of rows) {
    if (!row.order_item_id || !knownItemIds.has(row.order_item_id)) continue;
    records.push({ id: row.id, itemId: row.order_item_id, grams: row.grams, boxNo: row.box_no, manual: row.manual });
  }
  return records;
}

// 어떤 무게를 서버에 저장하나: 오늘 주문 화면에서, 사람이 손으로 넣은 무게만(가짜 저울 값은 시험이라 저장하지 않는다).
export const shouldPersist = (live: boolean, manual: boolean): boolean => live && manual;
