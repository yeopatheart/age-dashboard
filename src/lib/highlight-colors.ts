// 주문 목록 "강조할 상품"의 색(2026-11-27, 결정: docs/decisions/2026-11-27-highlight-colors.md). 상품명의 글자색만 바꾼다
// (색 바탕은 칩과 헷갈려 채택하지 않았다). 칩 바탕에서 읽히는 진한 색 가운데, 서로 그리고 "추가됨(초록)·수정됨(노랑)" 칸의 일반 상품명 글자색과
// 되도록 먼 색을 골라 앞에서부터 더 확실히 구분되게 놓았다. 색을 바꾸면 highlight-colors.test.ts가 서로의 차이와 대비를 확인한다.
// 2026-12-01에 6색에서 12색으로 늘렸고, 같은 날 칠판에서 어두운 색(갈색·올리브·와인 …)이 서로 비슷해 보여
// 색 이름이 분명한 12색으로 바꿨다(docs/decisions/2026-12-02-highlight-palette-distinct.md). 자동 배정은 앞에서부터라,
// 서로 뚜렷한 색을 앞에 두고 비슷한 쌍(초록·연두, 파랑·남색, 분홍·자홍, 빨강·장미)은 뒤로 보냈다.
// 그날 강조한 상품 하나(daily_product_highlights 한 줄).
export interface DailyHighlight {
  name: string;
  position: number;
}

export const HIGHLIGHT_COLORS = [
  '#e50501', // 빨강
  '#0076c0', // 파랑
  '#038515', // 초록
  '#891afe', // 보라
  '#d70f8f', // 분홍
  '#098075', // 청록
  '#cd4100', // 주황
  '#0e68f8', // 남색
  '#c603d2', // 자홍
  '#e20352', // 장미
  '#027c9a', // 하늘
  '#468001', // 연두
];
// 색 고르기 버튼의 이름(HIGHLIGHT_COLORS와 같은 순서).
export const HIGHLIGHT_COLOR_NAMES = ['빨강', '파랑', '초록', '보라', '분홍', '청록', '주황', '남색', '자홍', '장미', '하늘', '연두'];

// 저장된 position이 곧 색 자리다(daily_product_highlights.position). 목록에서 몇 번째인지로 정하지 않으므로,
// 다른 상품을 해제해도 남은 상품의 색은 바뀌지 않는다. 색 자리 = position을 색 개수로 나눈 나머지(0부터).
export function highlightSlotOf(position: number): number {
  const n = HIGHLIGHT_COLORS.length;
  return ((position % n) + n) % n;
}

export function highlightColorOf(position: number): string {
  return HIGHLIGHT_COLORS[highlightSlotOf(position)];
}

// 그 색 자리에 해당하는 아직 안 쓴 번호. 사용자가 색을 직접 고를 때는 다른 상품과 같은 색이어도 된다.
export function positionInSlot(used: number[], slot: number): number {
  const taken = new Set(used);
  let position = slot;
  while (taken.has(position)) position += HIGHLIGHT_COLORS.length;
  return position;
}

// 상품의 색을 직접 골랐을 때 저장할 position. 강조가 꺼진 상품이면 켜면서 줄 번호이고, 이미 그 색이면 바꿀 것이 없어 null이다.
export function positionForColor(list: DailyHighlight[], name: string, slot: number): number | null {
  const own = list.find((h) => h.name === name);
  if (own && highlightSlotOf(own.position) === slot) return null;
  return positionInSlot(list.filter((h) => h.name !== name).map((h) => h.position), slot);
}

// 색 자리별로 그 색을 쓰고 있는 다른 상품 이름들. 색을 고를 때 모르고 겹치지 않게 팔레트에 표시한다.
export function highlightSlotUsers(list: DailyHighlight[], exceptName: string): Map<number, string[]> {
  const users = new Map<number, string[]>();
  for (const h of list) {
    if (h.name === exceptName) continue;
    const slot = highlightSlotOf(h.position);
    users.set(slot, [...(users.get(slot) ?? []), h.name]);
  }
  return users;
}

// 새로 강조하는 상품의 position. 그 상품에 지난번에 쓴 색(preferredSlot, 0078)이 지금 비어 있으면 그 색을 준다.
// 기억이 없거나 다른 상품이 쓰고 있으면 가장 적게 쓰는 색 자리(같으면 앞쪽 색)를 고른다. 그래서 빈 색이 있으면 반드시 빈 색을 받고,
// 색 수를 넘으면 앞 색부터 한 번씩 더 쓴다. 서버 저장과 화면의 즉시 반영이 같은 값을 쓴다.
export function nextHighlightPosition(used: number[], preferredSlot?: number | null): number {
  const count = Array<number>(HIGHLIGHT_COLORS.length).fill(0);
  for (const p of used) count[highlightSlotOf(p)] += 1;
  const preferredFree = preferredSlot != null && count[preferredSlot] === 0;
  return positionInSlot(used, preferredFree ? preferredSlot : count.indexOf(Math.min(...count)));
}
