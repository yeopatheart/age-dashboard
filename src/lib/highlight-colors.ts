// 주문 목록 "강조할 상품"의 색(2026-11-27, 결정: docs/decisions/2026-11-27-highlight-colors.md).
// 2026-12-07부터 상품명 글자 뒤에 진한 색 음영을 깔고 글자는 검정·흰색 중 잘 읽히는 쪽으로 쓴다
// (글자색만 바꾸면 칠판에서 멀리서 구분이 안 됐다: docs/decisions/2026-12-07-highlight-shade.md).
// 12색은 서로 그리고 칩의 연한 바탕과 최대한 먼 색을 계산해 골랐고, 이름이 분명한 색(빨강·노랑 …)으로만 채웠다.
// 자동 배정은 앞에서부터라 서로 가장 뚜렷한 6색을 앞에 두었다. 색을 바꾸면 highlight-colors.test.ts가 서로의 차이와 대비를 확인한다.
// 그날 강조한 상품 하나(daily_product_highlights 한 줄).
export interface DailyHighlight {
  name: string;
  position: number;
}

export const HIGHLIGHT_COLORS = [
  '#bb1b1b', // 빨강
  '#1961b3', // 파랑
  '#e2c712', // 노랑
  '#1b6218', // 초록
  '#1ab6f9', // 하늘
  '#e25aac', // 분홍
  '#080f49', // 남색
  '#089b8c', // 청록
  '#4a301c', // 갈색
  '#ef6b06', // 주황
  '#8019e6', // 보라
  '#88f906', // 연두
];
// 음영 위 글자색(HIGHLIGHT_COLORS와 같은 순서). 검정·흰색 중 대비가 큰 쪽이다.
export const HIGHLIGHT_TEXT_COLORS = ['#ffffff', '#ffffff', '#000000', '#ffffff', '#000000', '#000000', '#ffffff', '#000000', '#ffffff', '#000000', '#ffffff', '#000000'];
// 색 고르기 버튼의 이름(HIGHLIGHT_COLORS와 같은 순서).
export const HIGHLIGHT_COLOR_NAMES = ['빨강', '파랑', '노랑', '초록', '하늘', '분홍', '남색', '청록', '갈색', '주황', '보라', '연두'];

// 저장된 position이 곧 색 자리다(daily_product_highlights.position). 목록에서 몇 번째인지로 정하지 않으므로,
// 다른 상품을 해제해도 남은 상품의 색은 바뀌지 않는다. 색 자리 = position을 색 개수로 나눈 나머지(0부터).
export function highlightSlotOf(position: number): number {
  const n = HIGHLIGHT_COLORS.length;
  return ((position % n) + n) % n;
}

// 강조 음영과 그 위 글자색. 음영은 box-shadow로 글자 둘레를 조금 넓혀 칠한다(여백을 넣지 않아 칩 크기·줄바꿈이 그대로다).
export interface HighlightShade {
  background: string;
  text: string;
}

export function highlightShadeOf(position: number): HighlightShade {
  const slot = highlightSlotOf(position);
  return { background: HIGHLIGHT_COLORS[slot], text: HIGHLIGHT_TEXT_COLORS[slot] };
}

export function highlightShadeStyle({ background, text }: HighlightShade) {
  return { backgroundColor: background, color: text, boxShadow: `0 0 0 2px ${background}`, borderRadius: 3, boxDecorationBreak: 'clone', WebkitBoxDecorationBreak: 'clone' } as const;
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
