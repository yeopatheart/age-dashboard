// 계량 화면에서 잰 무게를 정산 줄에 쓰는 규칙(순수 함수). 결정은 docs/decisions/2026-12-24-settlement-weights.md.
import { weighUnitOf } from '../weighing/lines.ts'; // 상대 경로+.ts: 단위 테스트(node --test)가 @ 별칭을 못 푼다

// 한 주문 줄에 담은 기록을 더한 값
export interface WeighedSum {
  grams: number;
  fish: number | null; // 마리 수 주문을 잰 마리 수. 마리 수를 모르는 기록이 섞이면 null
}

export interface Weighed {
  kg: number; // 정산 수량 규칙(소수 둘째 자리)에 맞춘 무게
  // used: 정산 수량으로 쓴다 / mismatch: 잰 마리 수가 출고 수량과 달라 쓰지 않는다 / info: 옆에 보여 주기만 한다
  use: 'used' | 'mismatch' | 'info';
  fish: number | null;
}

export interface WeighingSource {
  order_item_id: string | null;
  grams: number;
  fish_count: number | null;
}

export function sumWeighings(rows: WeighingSource[]): Map<string, WeighedSum> {
  const sums = new Map<string, WeighedSum>();
  for (const r of rows) {
    if (!r.order_item_id) continue;
    const s = sums.get(r.order_item_id) ?? { grams: 0, fish: 0 };
    const fish = r.fish_count === null ? null : Number(r.fish_count);
    sums.set(r.order_item_id, { grams: s.grams + r.grams, fish: s.fish === null || fish === null ? null : s.fish + fish });
  }
  return sums;
}

// 마리 수 주문은 출고한 마리를 모두 쟀을 때만 무게로 청구한다. kg 주문은 주문한 양으로 청구하고 잰 무게는 보여 주기만 한다(사용자 결정).
// 부가중량이 붙은 주문("3미 + 1.3kg")은 잰 무게에 그 몫이 들었는지 알 수 없어 보여 주기만 한다.
export function weighedOf(line: { quantity: number; unit: string; secondaryWeightKg: number | null }, sum: WeighedSum | undefined): Weighed | null {
  const unit = weighUnitOf(line.unit);
  if (!sum || unit === null) return null;
  const kg = Math.round(sum.grams / 10) / 100;
  if (kg <= 0) return null;
  if (unit === 'kg' || sum.fish === null || (line.secondaryWeightKg ?? 0) > 0) return { kg, use: 'info', fish: null };
  return { kg, use: sum.fish === line.quantity ? 'used' : 'mismatch', fish: sum.fish };
}

interface WeighedRow {
  weighed: Weighed | null;
  quantity: number;
  unit: string;
  original: { quantity: number; unit: string };
}
const orderText = (row: WeighedRow): string => `${Number(row.original.quantity.toFixed(2))}${row.original.unit}`;

// 정산 화면의 수량 옆 설명. 잰 기록이 없으면 null.
export function weighedNote(row: WeighedRow): string | null {
  const w = row.weighed;
  if (!w) return null;
  if (w.use === 'info') return `잰 무게 ${w.kg}kg`;
  if (w.use === 'mismatch') return `${(w.fish ?? 0) < row.original.quantity ? '일부만 잼' : '잰 마리 수가 다름'} ${w.fish}/${orderText(row)}`;
  return row.quantity === w.kg && row.unit === 'kg' ? `주문 ${orderText(row)}` : `주문 ${orderText(row)} · 잰 무게 ${w.kg}kg`;
}

// 엑셀의 주문 칸(참고용): 주문 수량. 잰 무게를 쓰지 않은 줄은 까닭을 붙인다.
export function weighedOrderCell(row: WeighedRow): string {
  return row.weighed && row.weighed.use !== 'used' ? `${orderText(row)} (${weighedNote(row)})` : orderText(row);
}

// 고객 메시지에 함께 쓸 주문 수량("9미"). 무게로 청구하는 줄이 아니면 null.
export const billedOrder = (row: WeighedRow): string | null => (row.weighed?.use === 'used' && row.unit === 'kg' ? orderText(row) : null);
