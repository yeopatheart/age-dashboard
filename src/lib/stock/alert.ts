// 박스 할당 화면 위에 띄우는 박스 부족 알림 계산(결정: docs/decisions/2026-12-05-box-stock-revision.md). 순수 함수라 서버가 부르고 단위 테스트로 검증한다.
import type { StockRow } from './overview.ts'; // 상대 경로+.ts: 단위 테스트(node --test)가 @ 별칭을 못 푼다

export interface StockAlertItem {
  boxName: string;
  days: number; // 재고 일수(도착 예정 포함)
  quantity: number; // 추정 재고(장)
  incoming: number; // 도착 예정(장)
}

export interface StockAlert {
  threshold: number; // 알림 기준 일수(토요일 지연 포함)
  delayed: boolean; // 토요일이라 기준에 하루를 더했는지
  shortages: StockAlertItem[]; // 재고 일수가 기준 이하인 종류(적은 순)
  recount: string[]; // 추정 재고가 음수라 다시 세어야 하는 종류
}

// 주문한 날 오늘(today)로부터 도착까지 낀 배송 없는 날 수. 17:00 전에 주문하면 다음 날 도착이고 일요일은 배송이 없어서, 토요일에 주문하면 월요일에 도착한다(하루 지연).
export function leadDelayDays(today: string): number {
  return new Date(`${today}T00:00:00Z`).getUTCDay() === 6 ? 1 : 0;
}

// 알림이 필요한 종류를 모은다. 사용을 끈 종류, 아직 센 적 없는 종류, 소진 속도를 몰라 재고 일수를 계산할 수 없는 종류는 알리지 않는다. 알릴 것이 없으면 null.
export function buildStockAlert(rows: StockRow[], alertDays: number, today: string): StockAlert | null {
  const delay = leadDelayDays(today);
  const threshold = alertDays + delay;
  const shortages: StockAlertItem[] = [];
  const recount: string[] = [];
  for (const row of rows) {
    if (!row.box.isActive || !row.estimate) continue;
    if (row.estimate.negative) {
      recount.push(row.box.name);
      continue;
    }
    if (row.days !== null && row.days <= threshold) shortages.push({ boxName: row.box.name, days: row.days, quantity: row.estimate.quantity, incoming: row.incoming });
  }
  if (shortages.length === 0 && recount.length === 0) return null;
  return { threshold, delayed: delay > 0, shortages: shortages.sort((a, b) => a.days - b.days), recount };
}
