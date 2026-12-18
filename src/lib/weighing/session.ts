// 계량 진행 계산(미 단위 주문): 저장된 기록으로 남은 줄·남은 양을 세고, 무게에 맞는 고객을 추천한다.
// 화면·DB 없이 돌아가는 순수 함수만 둔다(테스트: src/lib/weighing-session.test.ts).
import type { ProductTile, SizeRange, WeighLine } from './lines';

// 저울에서 한 번 담은 기록. 오늘 주문의 직접 입력 무게는 weighings 표에 저장하고, 시험 무게는 화면 안에서만 들고 있다.
export interface WeighRecord {
  id: string; // 패드 화면이 만든 uuid(저장한 기록도 같은 값)
  itemId: string;
  grams: number;
  boxNo: number; // 담은 박스 번호(모르면 0)
  manual: boolean; // 저울 값이 아니라 손으로 넣은 무게
}

export const savesOf = (records: WeighRecord[], itemId: string): number => records.filter((r) => r.itemId === itemId).length;

// 이 줄을 재야 하는 횟수. 박스가 둘이면 두 번 올린다.
export const needOf = (line: WeighLine): number => Math.max(1, line.boxes.length);

export const isLineDone = (line: WeighLine, records: WeighRecord[]): boolean => savesOf(records, line.itemId) >= needOf(line);

export const openLines = (tile: ProductTile, records: WeighRecord[]): WeighLine[] => tile.lines.filter((l) => !isLineDone(l, records));

export const isTileDone = (tile: ProductTile, records: WeighRecord[]): boolean => openLines(tile, records).length === 0;

// 지금 올릴 차례의 박스 번호(이미 담은 횟수 번째). 박스 할당을 아직 모르면 null.
export function boxNoOf(line: WeighLine, saves: number): number | null {
  return line.boxes[Math.min(saves, line.boxes.length - 1)] ?? null;
}

// 한 번 올릴 때 들어가는 마리 수(미 단위). 마리 수를 박스 수로 나눈다.
export const fishPerWeighing = (line: WeighLine): number => line.quantity / needOf(line);

// 상품 칸에 남은 양. 미 단위는 마리, kg 단위는 g(기록이 없는 동안은 주문 전체).
export function leftOf(tile: ProductTile, records: WeighRecord[]): number {
  let sum = 0;
  for (const line of tile.lines) {
    if (tile.unit === 'kg') {
      if (savesOf(records, line.itemId) === 0) sum += line.quantity * 1000;
    } else {
      sum += (line.quantity * Math.max(0, needOf(line) - savesOf(records, line.itemId))) / needOf(line);
    }
  }
  return Math.round(sum * 10) / 10;
}

export const customersLeft = (tile: ProductTile, records: WeighRecord[]): number =>
  new Set(openLines(tile, records).map((l) => l.dailyId)).size;

// 칸 아래 진행 막대(끝난 줄 비율, 0~100).
export function progressPct(tile: ProductTile, records: WeighRecord[]): number {
  if (tile.lines.length === 0) return 0;
  const done = tile.lines.filter((l) => isLineDone(l, records)).length;
  return Math.round((done / tile.lines.length) * 100);
}

export type Fit = 'ok' | 'free' | 'bad';

export interface FitResult {
  fit: Fit; // ok = 요구 크기에 맞음, free = 요구 없음, bad = 안 맞음
  avgG: number; // 마리당 평균 무게(g)
  diffG: number; // 안 맞을 때 요구 범위에서 벗어난 만큼(g)
}

// 올린 무게(g)를 이 줄 한 번분의 마리 수로 나눠 마리당 평균을 구하고 요구 크기와 견준다.
export function fitOf(line: WeighLine, totalG: number): FitResult {
  const avgG = Math.round(totalG / fishPerWeighing(line));
  const { minG, maxG } = line.size ?? { minG: null, maxG: null };
  if (minG != null && avgG < minG) return { fit: 'bad', avgG, diffG: minG - avgG };
  if (maxG != null && avgG > maxG) return { fit: 'bad', avgG, diffG: avgG - maxG };
  return { fit: minG == null && maxG == null ? 'free' : 'ok', avgG, diffG: 0 };
}

export interface RankedLine extends FitResult {
  line: WeighLine;
}

const FIT_RANK: Record<Fit, number> = { ok: 0, free: 1, bad: 2 };

// 넣을 고객 추천 순서: 요구에 맞는 줄 → 요구 없는 줄 → 안 맞는 줄(덜 벗어난 순). 같으면 주문 순서대로.
export function rankLines(open: WeighLine[], totalG: number): RankedLine[] {
  return open
    .map((line, index) => ({ index, ranked: { line, ...fitOf(line, totalG) } }))
    .sort((a, b) => FIT_RANK[a.ranked.fit] - FIT_RANK[b.ranked.fit] || a.ranked.diffG - b.ranked.diffG || a.index - b.index)
    .map((entry) => entry.ranked);
}

// 고객의 요구 크기(마리당 g)를 화면 글자로: "요구 280~350g" · "요구 300g 이상" · "요구 350g 이하" · "요구 없음".
export function sizeText(size: SizeRange | null): string {
  const g = (n: number): string => `${Math.round(n).toLocaleString('ko-KR')}g`;
  if (!size || (size.minG == null && size.maxG == null)) return '요구 없음';
  if (size.minG != null && size.maxG != null) return `요구 ${Math.round(size.minG).toLocaleString('ko-KR')}~${g(size.maxG)}`;
  if (size.minG != null) return `요구 ${g(size.minG)} 이상`;
  return `요구 ${g(size.maxG as number)} 이하`;
}

// 상품 고르기의 kg 상품 잔량: g을 kg으로 바꿔 쓴다. 37000 → "37kg", 2500 → "2.5kg", 1250 → "1.25kg"(소수 둘째 자리까지).
export function kgText(grams: number): string {
  return `${(Math.round(grams) / 1000).toLocaleString('ko-KR', { maximumFractionDigits: 2 })}kg`;
}
