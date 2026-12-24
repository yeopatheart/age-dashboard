// 계량대 패드의 상품 고르기: 오늘 주문 줄을 상품 칸으로 묶고, 순서를 정하고, 쪽으로 나눈다.
// 화면·DB 없이 돌아가는 순수 함수만 둔다(테스트: src/lib/weighing-lines.test.ts).

// 저울에 올리는 단위. '미'는 마리 수 주문('마리'도 같은 뜻), 'kg'은 무게 주문('키로'·'KG'도 같은 뜻). 주문 목록에서 단위를 직접 고치면 여러 표기가 들어올 수 있다. 팩·개 같은 단위는 저울에 올리지 않는다.
export type WeighUnit = 'mi' | 'kg';

export function weighUnitOf(unit: string): WeighUnit | null {
  const u = unit.trim().toLowerCase();
  if (u === '미' || u === '마리') return 'mi';
  if (u === 'kg' || u === '키로') return 'kg';
  return null;
}

// g 주문 상품을 재는 방식. 한 마리씩(큰 생선: 올릴 때마다 한 건, 마리마다 라벨) · 바구니째(작은 생선: 한 번에 합계 무게와 마리 수, 라벨 없음).
export type WeighMethod = 'piece' | 'basket';
export const isWeighMethod = (value: unknown): value is WeighMethod => value === 'piece' || value === 'basket';

// 한 화면에 보이는 상품 칸 수. 수량 글자가 22px 기준보다 작아지면 이 값만 줄인다.
export const TILES_PER_PAGE = 30;

// 계량 대상 주문 한 줄(취소·미출고를 뺀 살아 있는 줄).
export interface WeighLine {
  itemId: string;
  dailyId: string; // 고객 카드(daily_businesses) id
  customer: string; // 화면에 보이는 고객 이름
  product: string;
  unit: WeighUnit;
  quantity: number; // 미 단위면 마리 수, kg 단위면 kg. 물량이 모자라 줄였으면 줄인 양
  ordered?: number; // 물량이 모자라 줄인 줄의 원래 주문 양
  boxes: number[]; // 이 줄이 들어가는 박스 번호(작은 순). 한 번 올릴 때마다 한 박스씩 채운다. 모르면 빈 배열(재는 횟수는 1번으로 본다)
  size: SizeRange | null; // 마리당 요구 크기. 없으면 제한 없음
}

// 하루치 계량 대상과, 주문이 바뀌었을 때 이 화면과 관계있는지 가리는 데 쓰는 id들.
export interface WeighDay {
  lines: WeighLine[];
  undecided: Record<string, number>; // 수량 미정인 상품 → 고객 수(주문 목록의 "미정"). 수량이 정해지면 lines로 옮겨 온다
  others: { product: string; unit: string; quantity: number }[]; // 저울에 올리지 않는 주문의 합계(팩·개 단위, 상품 관리에서 중량 측정을 끈 상품). 오늘 마감에서 확인만 한다
  dailyIds: string[];
  itemIds: string[];
}

// 상품 관리에서 중량 측정을 끈 상품(off)을 재는 목록에서 빼고 합계로만 남긴다.
// 이미 잰 기록이 있는 상품(weighed)은 끄더라도 그날은 그대로 둔다: 담은 기록이 "남은 것"으로 잘못 보이지 않게.
export function hideUnweighed(day: WeighDay, off: Iterable<string>, weighed: Iterable<string>): WeighDay {
  const keep = new Set(weighed);
  const hidden = new Set([...off].map((name) => name.trim()).filter((name) => !keep.has(name)));
  if (hidden.size === 0) return day;
  const others = new Map(day.others.map((o) => [`${o.product}|${o.unit}`, o]));
  for (const line of day.lines) {
    const product = line.product.trim();
    if (!hidden.has(product)) continue;
    const unit = line.unit === 'kg' ? 'kg' : '미';
    const key = `${product}|${unit}`;
    others.set(key, { product, unit, quantity: (others.get(key)?.quantity ?? 0) + line.quantity });
  }
  return {
    ...day,
    lines: day.lines.filter((l) => !hidden.has(l.product.trim())),
    undecided: Object.fromEntries(Object.entries(day.undecided).filter(([name]) => !hidden.has(name))),
    others: [...others.values()].sort((a, b) => a.product.localeCompare(b.product, 'ko')),
  };
}

// 마리당 요구 무게 범위(g). 한쪽만 있으면(이상·이하) 다른 쪽은 null이다.
export interface SizeRange {
  minG: number | null;
  maxG: number | null;
}

export function sizeRangeOf(spec: SizeRange | null): SizeRange | null {
  if (!spec || (spec.minG == null && spec.maxG == null)) return null; // 큰거·작은거처럼 g 범위가 없으면 제한 없음으로 본다
  return { minG: spec.minG, maxG: spec.maxG };
}

// 상품 칸 하나 = 상품 이름 하나. 마리 수로 받은 주문(미)과 무게로 받은 주문(kg)이 섞여 있을 수 있고, 재는 화면은 고객 줄의 단위가 정한다.
export interface ProductTile {
  key: string; // 상품 이름
  name: string;
  lines: WeighLine[];
}

export function groupTiles(lines: WeighLine[]): ProductTile[] {
  const byName = new Map<string, ProductTile>();
  for (const line of lines) {
    const name = line.product.trim();
    const tile = byName.get(name);
    if (tile) tile.lines.push(line);
    else byName.set(name, { key: name, name, lines: [line] });
  }
  return [...byName.values()];
}

// 순서: 안 끝난 상품(주문한 고객이 많은 순) → 끝난 상품(같은 순). 미와 kg은 수량을 합칠 수 없어서 고객 수로 비교한다. 동률은 이름 가나다순.
export function orderTiles(tiles: ProductTile[], isDone: (tile: ProductTile) => boolean): ProductTile[] {
  const rank = new Map(tiles.map((t) => [t, { done: isDone(t), customers: new Set(t.lines.map((l) => l.dailyId)).size }]));
  return [...tiles].sort((a, b) => {
    const x = rank.get(a)!;
    const y = rank.get(b)!;
    if (x.done !== y.done) return x.done ? 1 : -1;
    return y.customers - x.customers || a.name.localeCompare(b.name, 'ko');
  });
}

export function paginate<T>(items: T[], size: number): T[][] {
  if (size < 1) throw new Error('page size must be at least 1');
  const pages: T[][] = [];
  for (let i = 0; i < items.length; i += size) pages.push(items.slice(i, i + size));
  return pages;
}
