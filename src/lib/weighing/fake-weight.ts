import type { WeighLine, WeighMethod } from './lines';

// 시험 도구용: 이 줄에 올릴 가짜 생선 무게(g). good은 요구 크기에 맞는 무게, bad는 요구에서 벗어난 무게다.
export function fakeWeightG(line: WeighLine, kind: 'good' | 'bad', random: () => number = Math.random): number {
  const per = line.quantity / Math.max(1, line.boxes.length); // 한 번 올릴 때 들어가는 마리 수
  const minG = line.size?.minG ?? null;
  const maxG = line.size?.maxG ?? null;
  let avg: number;
  if (minG != null && maxG != null) avg = kind === 'good' ? (minG + maxG) / 2 + (random() - 0.5) * 20 : minG * 0.78;
  else if (minG != null) avg = kind === 'good' ? minG * 1.1 : minG * 0.78;
  else if (maxG != null) avg = kind === 'good' ? maxG * 0.9 : maxG * 1.3;
  else avg = kind === 'good' ? 300 + random() * 40 : 240;
  return Math.max(1, Math.round(avg * per));
}

// 시험 도구용: g 주문 고객에게 올릴 가짜 무게(g). 한 마리씩은 주문의 1/5쯤, 바구니째는 1/2쯤이다.
export function fakeGramWeightG(goalG: number, method: WeighMethod, random: () => number = Math.random): number {
  const per = goalG / (method === 'piece' ? 5 : 2);
  return Math.max(10, Math.round((per * (0.9 + random() * 0.2)) / 10) * 10);
}
