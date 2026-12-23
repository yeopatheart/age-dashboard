// 물량이 모자랄 때의 순수 규칙: 남은 양을 고른 순서대로 나누고, 주문보다 적게 주기로 한 줄을 화면에 반영한다.
// 실제 주문(order_items)과 정산은 바꾸지 않는다. 테스트: src/lib/weighing-shortage.test.ts.
import type { WeighLine } from './lines';
import { gGoalG, gTotalG, weighedFish, type WeighRecord } from './session.ts';

/** 주문 줄 id → 줄 수 있는 양(마리 수 주문은 마리, 무게 주문은 g). 0이면 못 줌. */
export type Shortages = Record<string, number>;

export interface CutLine {
  line: WeighLine; // 원래 주문
  allowed: number;
}

// 주문 양과 잰 양을 물량 부족의 단위(마리 또는 g)로.
export const orderedOf = (line: WeighLine): number => (line.unit === 'kg' ? gGoalG(line) : line.quantity);
const weighedOf = (line: WeighLine, records: WeighRecord[]): number => (line.unit === 'kg' ? gTotalG(records, line.itemId) : weighedFish(line, records));
/** 이 줄에 더 필요한 양. */
export const needMore = (line: WeighLine, records: WeighRecord[]): number => Math.max(0, orderedOf(line) - weighedOf(line, records));

/** 줄이기로 한 양을 주문 줄에 반영한다. 못 주는 줄은 양이 0이라 이미 끝난 줄로 본다. 주문이 줄어 이제 모자라지 않으면 원래대로다. */
export function applyShortages(lines: WeighLine[], shortages: Shortages): { lines: WeighLine[]; cut: CutLine[] } {
  const out: WeighLine[] = [];
  const cut: CutLine[] = [];
  for (const line of lines) {
    const allowed = shortages[line.itemId];
    if (allowed === undefined || allowed >= orderedOf(line)) {
      out.push(line);
      continue;
    }
    cut.push({ line, allowed });
    out.push({ ...line, quantity: line.unit === 'kg' ? allowed / 1000 : allowed, ordered: line.quantity });
  }
  return { lines: out, cut };
}

/** 남은 물량을 고른 순서대로 채운다. 마지막 고객은 남는 만큼만 받는다. given에 없는 줄은 아직 순서를 안 정한 고객이다. */
export function allocate(lines: WeighLine[], records: WeighRecord[], stock: number, order: string[]): { given: Map<string, number>; rest: number } {
  const given = new Map<string, number>();
  let rest = stock;
  for (const id of order) {
    const line = lines.find((l) => l.itemId === id);
    if (!line) continue;
    const amount = Math.min(rest, needMore(line, records));
    given.set(id, amount);
    rest -= amount;
  }
  return { given, rest };
}

/** 나눈 결과를 저장할 값으로: 이미 잰 양 + 더 줄 양. 순서를 안 정한 줄은 더 주지 않는다. 모자라지 않는 줄은 넣지 않는다. */
export function shortagesFrom(lines: WeighLine[], records: WeighRecord[], given: ReadonlyMap<string, number>): Shortages {
  const out: Shortages = {};
  for (const line of lines) {
    const allowed = Math.round(weighedOf(line, records) + (given.get(line.itemId) ?? 0));
    if (allowed < (line.unit === 'kg' ? Math.round((line.ordered ?? line.quantity) * 1000) : (line.ordered ?? line.quantity))) out[line.itemId] = allowed;
  }
  return out;
}
