import type { WeighLine } from '@/lib/weighing/lines';
import { boxNoOf, gGoalG, gStatusOf, gTotalG, isLineDone, sizeText, type Fit, type WeighRecord } from '@/lib/weighing/session';
import type { CustomerItem } from './customer-grid';
import { fmt } from './pad-ui';

// 고객 칸에 보일 글자. 마리 수 주문(lineItem)과 무게 주문(gLineItem)이 한 목록에 섞여 나온다.
export function lineItem(line: WeighLine, records: WeighRecord[], fit: Fit | null): CustomerItem {
  const done = isLineDone(line, records);
  const mark = fit === 'ok' ? ' ✓' : fit === 'bad' ? ' ⚠' : '';
  return {
    key: line.itemId,
    name: line.customer,
    box: boxNoOf(line, records),
    done,
    qty: `${fmt(line.quantity)}미`,
    req: done ? '끝' : `${sizeText(line.size)}${mark}`,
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
    qty: `주문 ${fmt(gGoalG(line))}g`,
    req: done ? '끝' : total > 0 ? `담은 ${fmt(total)}g` : '아직 안 담음',
    tone: done ? 'done' : status === 'ok' ? 'ok' : status === 'more' ? 'bad' : 'free',
  };
}

export const itemOf = (line: WeighLine, records: WeighRecord[]): CustomerItem => (line.unit === 'kg' ? gLineItem(line, records) : lineItem(line, records, null));
