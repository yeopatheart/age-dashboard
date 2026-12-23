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
  quantity: number; // 미 단위면 마리 수, kg 단위면 kg
  boxes: number[]; // 이 줄이 들어가는 박스 번호(작은 순). 한 번 올릴 때마다 한 박스씩 채운다. 모르면 빈 배열(재는 횟수는 1번으로 본다)
  size: SizeRange | null; // 마리당 요구 크기. 없으면 제한 없음
}

// 하루치 계량 대상과, 주문이 바뀌었을 때 이 화면과 관계있는지 가리는 데 쓰는 id들.
export interface WeighDay {
  lines: WeighLine[];
  undecided: Record<string, number>; // 수량 미정인 상품 → 고객 수(주문 목록의 "미정"). 수량이 정해지면 lines로 옮겨 온다
  dailyIds: string[];
  itemIds: string[];
}

// 마리당 요구 무게 범위(g). 한쪽만 있으면(이상·이하) 다른 쪽은 null이다.
export interface SizeRange {
  minG: number | null;
  maxG: number | null;
}

// 상품 칸 하나 = 같은 상품 이름 + 같은 단위. 활전갱이 미와 활전갱이 kg은 칸이 둘이다(재는 방식이 다르다).
export interface ProductTile {
  key: string;
  name: string;
  unit: WeighUnit;
  lines: WeighLine[];
}

export function tileKey(name: string, unit: WeighUnit): string {
  return `${name}|${unit}`;
}

export function groupTiles(lines: WeighLine[]): ProductTile[] {
  const byKey = new Map<string, ProductTile>();
  for (const line of lines) {
    const name = line.product.trim();
    const key = tileKey(name, line.unit);
    const tile = byKey.get(key);
    if (tile) tile.lines.push(line);
    else byKey.set(key, { key, name, unit: line.unit, lines: [line] });
  }
  return [...byKey.values()];
}

const UNIT_RANK: Record<WeighUnit, number> = { mi: 0, kg: 1 };

// 주문량 = 그 상품을 주문한 고객 수. 미와 kg은 수량을 합칠 수 없어서 고객 수로 비교한다.
// 같은 상품 이름이면 단위가 달라도 한 묶음으로 붙이고, 고객은 한 번만 센다.
// 묶음 순서: 안 끝난 묶음(주문량 많은 순) → 끝난 묶음(주문량 많은 순). 동률은 이름 가나다순.
export function orderTiles(tiles: ProductTile[], isDone: (tile: ProductTile) => boolean): ProductTile[] {
  const groups = new Map<string, ProductTile[]>();
  for (const tile of tiles) {
    const list = groups.get(tile.name);
    if (list) list.push(tile);
    else groups.set(tile.name, [tile]);
  }
  const ranked = [...groups.entries()].map(([name, list]) => ({
    name,
    list,
    customers: new Set(list.flatMap((t) => t.lines.map((l) => l.dailyId))).size,
    done: list.every(isDone),
  }));
  ranked.sort((a, b) => {
    if (a.done !== b.done) return a.done ? 1 : -1;
    if (a.customers !== b.customers) return b.customers - a.customers;
    return a.name.localeCompare(b.name, 'ko');
  });
  return ranked.flatMap((g) =>
    [...g.list].sort((a, b) => b.lines.length - a.lines.length || UNIT_RANK[a.unit] - UNIT_RANK[b.unit]),
  );
}

export function paginate<T>(items: T[], size: number): T[][] {
  if (size < 1) throw new Error('page size must be at least 1');
  const pages: T[][] = [];
  for (let i = 0; i < items.length; i += size) pages.push(items.slice(i, i + size));
  return pages;
}
