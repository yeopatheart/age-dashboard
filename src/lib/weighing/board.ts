// 주문 목록(칠판) 상품 칸에 얹는 잰 무게 글자(순수 함수). 결정은 docs/decisions/2026-12-24-board-weights.md.
// 지금까지 손으로 적던 것과 같은 것을 쓴다: 마리 수 주문은 무게(g), kg 주문은 들어간 마리 수.
import { weighUnitOf, type SizeRange, type WeighLine } from './lines.ts'; // 상대 경로+.ts: 단위 테스트(node --test)가 @ 별칭을 못 푼다
import { fitOf, gGoalG, gPieces, gStatusOf, gTotalG, isLineDone, weighedFish, type WeighedPart } from './session.ts';
import { applyShortages } from './shortage.ts';

export interface BoardItem {
  id: string;
  quantity: number;
  unit: string;
  unshippedQuantity: number;
  changeStatus: string;
  sizeRange?: SizeRange;
}

export interface BoardWeight {
  text: string;
  tone: 'ok' | 'warn' | 'busy' | 'out'; // 다 잼 · 요구와 다름 · 재는 중 · 취소돼 꺼낼 생선
}

// records: 이 줄에 담은 기록(담은 순서). allowed: 물량이 모자라 줄 수 있는 양(없으면 주문대로).
export function boardWeightOf(item: BoardItem, records: WeighedPart[], allowed?: number): BoardWeight | null {
  const unit = weighUnitOf(item.unit);
  if (unit === null || records.length === 0) return null;
  const total = gTotalG(records, item.id);
  const shipped = item.quantity - item.unshippedQuantity;
  if (item.changeStatus === 'cancelled' || shipped <= 0) return { text: `${total} 꺼내기`, tone: 'out' };

  const ordered: WeighLine = { itemId: item.id, dailyId: '', customer: '', product: '', unit, quantity: shipped, boxes: [], size: item.sizeRange ?? null };
  const [line] = applyShortages([ordered], allowed === undefined ? {} : { [item.id]: allowed }).lines;
  if (!isLineDone(line, records)) return { text: '재는 중', tone: 'busy' }; // 숫자를 쓰면 다 잰 무게로 잘못 읽는다

  if (unit === 'kg') {
    const status = gStatusOf(gGoalG(line), total, records.length);
    const mark = status === 'less' ? '▼' : status === 'more' ? '▲' : '';
    return { text: `${gPieces(records, item.id)}미${mark}`, tone: mark ? 'warn' : 'ok' };
  }
  const fit = fitOf(line, total, weighedFish(line, records));
  const mark = fit.fit !== 'bad' ? '' : fit.avgG < (line.size?.minG ?? 0) ? '▼' : '▲';
  // 큰 생선을 두 번 나눠 재면 손으로 적던 것처럼 따로 쓴다. 세 번부터는 칸에 안 들어가 합계만 쓴다.
  return { text: `${records.length === 2 ? records.map((r) => r.grams).join('·') : total}${mark}`, tone: mark ? 'warn' : 'ok' };
}
