import type { WeighLine } from '@/lib/weighing/lines';
import { boxNoOf, gGoalG, gStatusOf, gTotalG, isLineDone, sizeText, weighedFish, type Fit, type WeighRecord } from '@/lib/weighing/session';
import type { CustomerItem } from './customer-grid';
import { fmt } from './pad-ui';

const cannotGive = (line: WeighLine): boolean => line.ordered !== undefined && line.quantity === 0;
/** 무게 주문의 양: "주문 3,000g". 물량이 모자라 줄였으면 "3,000g 중 2,000g". */
export const goalText = (line: WeighLine): string => (line.ordered === undefined ? `주문 ${fmt(gGoalG(line))}g` : `${fmt(line.ordered * 1000)}g 중 ${fmt(gGoalG(line))}g`);
/** 마리 수 주문의 양: "5미". 줄였으면 "5미 중 2미", 일부만 담았으면 "5미 · 2미 더". */
function miText(line: WeighLine, records: WeighRecord[]): string {
  const order = line.ordered === undefined ? `${fmt(line.quantity)}미` : `${fmt(line.ordered)}미 중 ${fmt(line.quantity)}미`;
  const weighed = weighedFish(line, records);
  return weighed > 0 && !isLineDone(line, records) ? `${order} · ${fish(line.quantity - weighed)}미 더` : order;
}
/** 마리 수는 박스로 나누면 3.5처럼 나올 수 있다. */
export const fish = (n: number): string => n.toLocaleString('ko-KR', { maximumFractionDigits: 1 });

// 고객 칸에 보일 글자. 마리 수 주문(lineItem)과 무게 주문(gLineItem)이 한 목록에 섞여 나온다.
export function lineItem(line: WeighLine, records: WeighRecord[], fit: Fit | null): CustomerItem {
  const done = isLineDone(line, records);
  const mark = fit === 'ok' ? ' ✓' : fit === 'bad' ? ' ⚠' : '';
  return {
    key: line.itemId,
    name: line.customer,
    box: boxNoOf(line, records),
    done,
    qty: miText(line, records),
    req: cannotGive(line) ? '못 줌' : done ? '끝' : `${sizeText(line.size)}${mark}`,
    tone: done ? 'done' : (fit ?? 'free'),
  };
}

export function gLineItem(line: WeighLine, records: WeighRecord[]): CustomerItem {
  const done = isLineDone(line, records);
  const total = gTotalG(records, line.itemId);
  const status = gStatusOf(gGoalG(line), total, total > 0 ? 1 : 0);
  return {
    key: line.itemId,
    name: line.customer,
    box: line.boxes[0] ?? null,
    done,
    qty: goalText(line),
    req: cannotGive(line) ? '못 줌' : done ? '끝' : total > 0 ? `담은 ${fmt(total)}g` : '아직 안 담음',
    tone: done ? 'done' : status === 'ok' ? 'ok' : status === 'more' ? 'bad' : 'free',
  };
}

export const itemOf = (line: WeighLine, records: WeighRecord[]): CustomerItem => (line.unit === 'kg' ? gLineItem(line, records) : lineItem(line, records, null));
