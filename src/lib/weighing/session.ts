// 계량 진행 계산(미 단위 주문): 저장된 기록으로 남은 줄·남은 양을 세고, 무게에 맞는 고객을 추천한다.
// 화면·DB 없이 돌아가는 순수 함수만 둔다(테스트: src/lib/weighing-session.test.ts).
import type { ProductTile, SizeRange, WeighLine } from './lines';

// 저울에서 한 번 담은 기록. 오늘 주문의 직접 입력 무게는 weighings 표에 저장하고, 시험 무게는 화면 안에서만 들고 있다.
export interface WeighRecord {
  id: string; // 패드 화면이 만든 uuid(저장한 기록도 같은 값)
  itemId: string; // 담은 주문 줄. 주문이 지워졌으면 빈 문자열
  product: string; // 담을 때의 상품·고객 이름(주문이 취소된 뒤에도 무엇인지 알 수 있게)
  customer: string;
  grams: number;
  boxNo: number; // 담은 박스 번호(모르면 0)
  manual: boolean; // 저울 값이 아니라 손으로 넣은 무게
  pieces: number | null; // 바구니째 잰 g 주문의 마리 수. 한 마리씩·미 단위 주문은 null(건수가 마리 수)
  fish: number | null; // 마리 수 주문을 잴 때 이 무게에 든 마리 수. 무게 주문과 옛 기록은 null
  closes: boolean; // 이 기록으로 그 고객 줄을 끝냈다(g 주문)
  at: number; // 담은 시각(ms)
  edited: boolean; // 옮기거나 맞바꾼 적이 있다("수정됨")
}

// 끝났는지·얼마나 담았는지 셀 때 쓰는 값만(주문 목록의 칠판은 이만큼만 읽는다).
export type WeighedPart = Pick<WeighRecord, 'itemId' | 'grams' | 'pieces' | 'fish' | 'closes'>;

// ───────── 담은 기록 보기·지우기 ─────────
// 한 고객 줄에 담은 기록 묶음(카드 한 장). 기록은 담은 순서대로다.
export interface RecordGroup {
  key: string;
  customer: string;
  leftover: boolean; // 주문이 취소돼 갈 곳이 없는 기록("남은 것")
  records: WeighRecord[];
}

// 이 상품에 담은 기록을 고객 줄별로 묶는다. 남은 것이 맨 앞이고, 그다음은 가장 최근에 담은 고객부터다.
// leftovers: 주문 줄이 없어진 기록 가운데 이 상품의 것(live.ts의 leftoversOf).
export function groupRecords(tile: ProductTile, records: WeighRecord[], leftovers: WeighRecord[] = []): RecordGroup[] {
  const last = (g: RecordGroup): number => records.lastIndexOf(g.records[g.records.length - 1]);
  const byLatest = (groups: RecordGroup[]): RecordGroup[] => groups.filter((g) => g.records.length > 0).sort((a, b) => last(b) - last(a));
  const lost = new Map<string, WeighRecord[]>();
  for (const r of leftovers) lost.set(r.customer, [...(lost.get(r.customer) ?? []), r]);
  return [
    ...byLatest([...lost].map(([customer, list]) => ({ key: `left:${customer}`, customer, leftover: true, records: list }))),
    ...byLatest(tile.lines.map((l) => ({ key: l.itemId, customer: l.customer, leftover: false, records: records.filter((r) => r.itemId === l.itemId) }))),
  ];
}

export interface ShownGroup extends RecordGroup {
  hidden: number; // 자리가 모자라 안 보이는 앞 기록 수
}

// 옆 패널에 들어갈 만큼만 고른다(무게 칸 maxRows줄). 마지막 카드가 넘치면 최근 기록부터 보이고 몇 건이 더 있는지 센다.
export function fitGroups(groups: RecordGroup[], maxRows: number): ShownGroup[] {
  const shown: ShownGroup[] = [];
  let room = maxRows;
  for (const group of groups) {
    if (room === 0) break;
    const records = group.records.slice(-room);
    shown.push({ ...group, records, hidden: group.records.length - records.length });
    room -= records.length;
  }
  return shown;
}

// 기록 하나를 지운다. 끝낸 g 주문 줄이었으면 다시 열어 남은 고객으로 돌린다(서버의 voidWeighing과 같은 규칙).
export function dropRecord(records: WeighRecord[], id: string): WeighRecord[] {
  const target = records.find((r) => r.id === id);
  if (!target) return records;
  return records.filter((r) => r.id !== id).map((r) => (r.itemId === target.itemId && r.closes ? { ...r, closes: false } : r));
}

// 두 기록의 무게를 맞바꾼다. 화면에서는 고객·박스·순서가 그대로 있고 무게만 바뀐다.
// 기록(생선)이 서로의 자리로 가는 것이라 무게·마리 수·잰 시각·라벨은 기록을 따라간다(DB의 swap_weighings와 같은 규칙).
export function swapRecords(records: WeighRecord[], aId: string, bId: string): WeighRecord[] {
  const a = records.find((r) => r.id === aId);
  const b = records.find((r) => r.id === bId);
  if (!a || !b || a === b) return records;
  const into = (fish: WeighRecord, slot: WeighRecord): WeighRecord => ({ ...fish, itemId: slot.itemId, customer: slot.customer, boxNo: slot.boxNo, closes: slot.closes, edited: true });
  return records.map((r) => (r === a ? into(b, a) : r === b ? into(a, b) : r));
}

// 기록 하나를 다른 고객 줄로 옮긴다. 원래 줄은 다시 열리고, 받은 줄은 저절로 끝나지 않는다(g 주문).
export function moveRecord(records: WeighRecord[], id: string, line: WeighLine): WeighRecord[] {
  const target = records.find((r) => r.id === id);
  if (!target || target.itemId === line.itemId) return records;
  return [...dropRecord(records, id), { ...target, itemId: line.itemId, customer: line.customer, boxNo: boxNoOf(line, records) ?? 0, closes: false, edited: true }];
}

export const savesOf = (records: WeighRecord[], itemId: string): number => records.filter((r) => r.itemId === itemId).length;

// 이 줄을 재야 하는 횟수. 박스가 둘이면 두 번 올린다.
export const needOf = (line: WeighLine): number => Math.max(1, line.boxes.length);

// 마리 수 주문에 지금까지 담은 마리 수. 잴 때 마리 수를 적지 않은 옛 기록은 주문을 박스 수로 나눈 만큼으로 본다.
export const weighedFish = (line: WeighLine, records: WeighedPart[]): number =>
  records.filter((r) => r.itemId === line.itemId).reduce((sum, r) => sum + (r.fish ?? fishPerWeighing(line)), 0);

// 마리 수 주문은 주문한 마리 수를 다 담으면 끝난다(끝난 뒤 주문이 늘면 다시 열린다).
// g 주문은 사람이 "끝났어요"를 눌러 닫아야 끝난다(담은 무게가 주문과 같아도 마리를 더 담을 수 있다). 물량이 모자라 줄인 줄은 그만큼 담으면 끝난다.
export const isLineDone = (line: WeighLine, records: WeighedPart[]): boolean =>
  line.unit === 'kg'
    ? records.some((r) => r.itemId === line.itemId && r.closes) || (line.ordered !== undefined && gTotalG(records, line.itemId) >= gGoalG(line))
    : weighedFish(line, records) >= line.quantity - 0.001;

export const openLines = (tile: ProductTile, records: WeighRecord[]): WeighLine[] => tile.lines.filter((l) => !isLineDone(l, records));

export const isTileDone = (tile: ProductTile, records: WeighRecord[]): boolean => openLines(tile, records).length === 0;

// 지금 올릴 차례의 박스 번호: 아직 담지 않은 첫 박스(앞 박스의 기록을 지웠으면 그 박스로 돌아간다). 다 담았으면 마지막 박스, 박스 할당을 아직 모르면 null.
export function boxNoOf(line: WeighLine, records: WeighRecord[]): number | null {
  const filled = new Set(records.filter((r) => r.itemId === line.itemId).map((r) => r.boxNo));
  return line.boxes.find((b) => !filled.has(b)) ?? line.boxes[line.boxes.length - 1] ?? null;
}

// 한 번 올릴 때 들어가는 마리 수(미 단위). 마리 수를 박스 수로 나눈다.
export const fishPerWeighing = (line: WeighLine): number => line.quantity / needOf(line);
// 이번에 올릴 마리 수: 남은 마리 수를 남은 박스 수로 나눈다.
export const fishNow = (line: WeighLine, records: WeighRecord[]): number => {
  const left = line.quantity - weighedFish(line, records);
  return left > 0.001 ? left / Math.max(1, needOf(line) - savesOf(records, line.itemId)) : fishPerWeighing(line);
};

// 상품에 남은 양: 마리 수 주문은 마리(mi), 무게 주문은 g. 둘은 합칠 수 없어서 따로 센다.
export interface Left {
  mi: number;
  g: number;
}
export function leftOf(tile: ProductTile, records: WeighRecord[]): Left {
  const left: Left = { mi: 0, g: 0 };
  for (const line of tile.lines) {
    if (isLineDone(line, records)) continue;
    if (line.unit === 'kg') left.g += Math.max(0, gGoalG(line) - gTotalG(records, line.itemId));
    else left.mi += line.quantity - weighedFish(line, records);
  }
  return { mi: Math.round(left.mi * 10) / 10, g: Math.round(left.g) };
}

// ───────── g 주문(무게로 받은 주문) ─────────
export const gGoalG = (line: WeighLine): number => Math.round(line.quantity * 1000);
export const gTotalG = (records: WeighedPart[], itemId: string): number => records.filter((r) => r.itemId === itemId).reduce((sum, r) => sum + r.grams, 0);
// 담은 마리 수: 바구니째는 적은 마리 수의 합, 한 마리씩은 건수.
export const gPieces = (records: WeighedPart[], itemId: string): number =>
  records.filter((r) => r.itemId === itemId).reduce((sum, r) => sum + (r.pieces ?? 1), 0);

// 담은 무게가 주문에서 이만큼(비율) 벗어나도 "주문에 맞아요"로 본다. 현장 기준이 정해지면 이 값만 바꾼다(시작값 ±10%).
export const G_TOLERANCE = 0.1;

export type GStatus = 'none' | 'less' | 'ok' | 'more';

// 이 고객 줄의 담은 무게 상태: 아직 없음 · 더 담아요(적음) · 주문에 맞아요 · 주문보다 많아요.
export function gStatusOf(goalG: number, totalG: number, count: number): GStatus {
  if (count === 0) return 'none';
  if (totalG < goalG * (1 - G_TOLERANCE)) return 'less';
  if (totalG > goalG * (1 + G_TOLERANCE)) return 'more';
  return 'ok';
}

// 한 줄을 끝낼 때 주문과 얼마나 다른가를 말로(맞으면 null).
export function gRangeText(goalG: number): string {
  const g = (n: number): string => Math.round(n).toLocaleString('ko-KR');
  return `허용 ${g(goalG * (1 - G_TOLERANCE))}~${g(goalG * (1 + G_TOLERANCE))}g`;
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

// 올린 무게(g)를 거기 든 마리 수(fish)로 나눠 마리당 평균을 구하고 요구 크기와 견준다.
export function fitOf(line: WeighLine, totalG: number, fish: number = fishPerWeighing(line)): FitResult {
  const avgG = Math.round(totalG / fish);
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
export function rankLines(open: WeighLine[], totalG: number, records: WeighRecord[]): RankedLine[] {
  return open
    .map((line, index) => ({ index, ranked: { line, ...fitOf(line, totalG, fishNow(line, records)) } }))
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

// 상품 고르기의 무게 주문 잔량: g을 kg으로 바꿔 쓴다. 37000 → "37kg", 2500 → "2.5kg", 1250 → "1.25kg"(소수 둘째 자리까지).
export function kgText(grams: number): string {
  return `${(Math.round(grams) / 1000).toLocaleString('ko-KR', { maximumFractionDigits: 2 })}kg`;
}
