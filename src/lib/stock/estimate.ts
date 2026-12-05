// 박스 재고 계산(결정: docs/decisions/2026-12-05-box-stock-revision.md). 저장하지 않고 이벤트(전수조사·재조사)와 사용량(박스 할당 제출 수)에서 매번 계산하는 순수 함수라
// 서버·화면이 같이 쓰고 단위 테스트로 검증한다. 날짜는 모두 'YYYY-MM-DD' 글자라 글자 비교가 곧 날짜 비교다.

// 전수조사·재조사 한 건. quantity는 그 시점의 실제 남은 장수이고, 그 값이 새 기준 재고가 된다.
export interface StockCount {
  boxId: string;
  date: string; // 센 날(한국 날짜)
  at: string; // 입력 시각(ISO). 같은 종류를 여러 번 입력하면 가장 나중이 현재 값이다
  quantity: number;
  // 센 시점에 그날 박스 할당 제출분이 이미 재고에서 빠져 있었는지(마감 후에 셌다). 아침에 셌으면 false라 그날 제출분도 뺀다.
  todayDeducted: boolean;
  voided: boolean; // 정정으로 무효 처리된 이벤트
}

// 박스 종류 하나의 날짜별 사용량(그날 박스 할당을 제출한 박스 수). 박스 리포트가 쓰는 집계와 같은 뜻이다.
export type UsageByDate = Record<string, number>;

// 한 종류의 현재 기준: 무효가 아닌 것 중 가장 나중에 입력한 전수조사·재조사. 없으면 null(첫 전수조사 전).
export function latestCount(counts: StockCount[], boxId: string): StockCount | null {
  let best: StockCount | null = null;
  for (const c of counts) {
    if (c.boxId !== boxId || c.voided) continue;
    if (best === null || c.at > best.at) best = c;
  }
  return best;
}

// 기준 이후 차감에 들어가는 사용량의 날짜 조건. 이미 빠진 상태로 셌으면 센 날 다음 날부터, 아니면 센 날부터 센다.
const isDeducted = (count: StockCount, orderDate: string): boolean => (count.todayDeducted ? orderDate > count.date : orderDate >= count.date);

export interface StockEstimate {
  quantity: number; // 추정 재고(장). 음수가 되면 그대로 두고 negative로 알린다
  deducted: number; // 기준 이후 차감한 장수
  received: number; // 기준 이후 입고한 장수
  negative: boolean; // 입고 입력 누락이나 센 숫자 오류 가능성 → 다시 세어야 한다
}

// 추정 재고 = 기준 수량 + 기준 이후 입고 − 기준 이후 제출한 박스 수. 사용량은 현재 박스 기록으로 매번 다시 세므로 재제출·삭제해도 이중으로 빼지 않는다.
// received는 기준(센 시각) 이후에 입력한 입고 장수의 합이다(trade.ts의 receivedSince).
export function estimateStock(count: StockCount, usage: UsageByDate, received = 0): StockEstimate {
  const deducted = Object.entries(usage).reduce((sum, [date, n]) => (isDeducted(count, date) ? sum + n : sum), 0);
  const quantity = count.quantity + received - deducted;
  return { quantity, deducted, received, negative: quantity < 0 };
}

export const BURN_WINDOW_DAYS = 14; // 소진 속도를 평균내는 영업일 수

// 영업일 = 박스가 한 개라도 제출된 날. before(보통 오늘) 이전의 가장 최근 window일. 오늘은 아직 덜 제출됐을 수 있어 호출하는 쪽이 정한다.
export function recentBusinessDays(businessDays: string[], before: string, window = BURN_WINDOW_DAYS): string[] {
  return [...new Set(businessDays)].filter((d) => d < before).sort().reverse().slice(0, window);
}

export interface BurnRate {
  perDay: number; // 하루 평균 사용 장수
  days: number; // 평균에 쓴 영업일 수
  short: boolean; // window보다 적은 영업일로 계산했다("데이터 부족")
}

// 하루 소진 속도 = 최근 영업일의 이 종류 사용량 합 ÷ 영업일 수. 영업일이 하나도 없으면 null.
export function burnRate(usage: UsageByDate, days: string[], window = BURN_WINDOW_DAYS): BurnRate | null {
  if (days.length === 0) return null;
  const total = days.reduce((sum, d) => sum + (usage[d] ?? 0), 0);
  return { perDay: total / days.length, days: days.length, short: days.length < window };
}

// 재고 일수 = (추정 재고 + 도착 예정) ÷ 하루 소진 속도. 소진 속도를 모르거나 0이면 null(계산할 수 없다), 재고가 0 이하이면 0.
export function stockDays(quantity: number, incoming: number, rate: BurnRate | null): number | null {
  if (rate === null || rate.perDay <= 0) return null;
  const total = quantity + incoming;
  return total <= 0 ? 0 : total / rate.perDay;
}
