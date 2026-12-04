// 발주·입고 계산(결정: docs/decisions/2026-12-05-box-stock-revision.md). 순수 함수라 서버·화면이 같이 쓰고 단위 테스트로 검증한다.
// 무효(void) 처리된 사건은 호출하는 쪽에서 미리 뺀다.

export interface StockTrade {
  id: string;
  boxId: string;
  kind: 'order' | 'receipt';
  at: string; // 입력 시각(ISO)
  quantity: number; // 장수(= 묶음 수 × 그 시점의 묶음당 장수)
  bundles: number;
}

// 한 종류의 도착 예정(장) = 발주했지만 아직 입고되지 않은 수량. 사건을 시간 순서로 보면서 입고를 가장 오래된 미입고 발주부터 채운다.
// 발주보다 많이 들어온 입고, 발주 전에 들어온 입고는 다음 발주에 쓰이지 않고 버려진다(그래야 한 번의 실수가 이후 발주 계산에 남지 않는다).
export function incomingStock(trades: StockTrade[]): number {
  const open: number[] = [];
  for (const t of [...trades].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.id < b.id ? -1 : 1))) {
    if (t.kind === 'order') {
      open.push(t.quantity);
      continue;
    }
    let left = t.quantity;
    while (left > 0 && open.length > 0) {
      const used = Math.min(left, open[0]);
      open[0] -= used;
      left -= used;
      if (open[0] === 0) open.shift();
    }
  }
  return open.reduce((sum, n) => sum + n, 0);
}

// 기준(센 시각) 이후에 입력한 입고의 장수 합. 기준보다 먼저 입력한 입고는 센 숫자에 이미 들어 있다고 본다.
export function receivedSince(trades: StockTrade[], since: string): number {
  return trades.filter((t) => t.kind === 'receipt' && t.at > since).reduce((sum, t) => sum + t.quantity, 0);
}

export interface OrderSuggestion {
  needSheets: number; // 부족한 장수(추가 수량 포함, 0 이하이면 0)
  bundles: number; // 묶음 단위로 올림한 발주 묶음 수
  sheets: number; // bundles × 묶음당 장수
}

// 발주 수량 제안 = (확보 일수 × 하루 소진 속도 + 추가 수량 − (추정 재고 + 도착 예정))를 묶음 단위로 올림한다. 묶음당 장수를 모르면 null.
// 추정 재고가 음수이면(입고 누락·센 숫자 오류 가능성) 0으로 보고 계산한다. 소진 속도를 모르면 하루 0장으로 본다(추가 수량만 계산에 든다).
export function suggestOrder(p: { stock: number; incoming: number; perDay: number | null; targetDays: number; extra: number; bundleSize: number | null }): OrderSuggestion | null {
  if (p.bundleSize === null || p.bundleSize <= 0) return null;
  const need = (p.perDay ?? 0) * p.targetDays + p.extra - (Math.max(p.stock, 0) + p.incoming);
  const needSheets = need > 0 ? Math.ceil(need) : 0;
  const bundles = needSheets > 0 ? Math.ceil(needSheets / p.bundleSize) : 0;
  return { needSheets, bundles, sheets: bundles * p.bundleSize };
}
