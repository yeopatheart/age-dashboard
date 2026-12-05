// 박스 재고 화면이 보여 줄 종류별 한 줄(StockRow)을 만든다. 순수 함수라 데이터를 읽는 쪽(server.ts)과 화면이 따로 테스트된다.
import { burnRate, estimateStock, latestCount, recentBusinessDays, stockDays, type BurnRate, type StockCount, type StockEstimate, type UsageByDate } from './estimate.ts'; // 상대 경로+.ts: 단위 테스트(node --test)가 @ 별칭을 못 푼다
import { incomingStock, receivedSince, type StockTrade } from './trade.ts';

export interface StockBox {
  id: string;
  name: string;
  isMulbong: boolean;
  isActive: boolean;
  bundleSize: number | null; // 발주 묶음당 장수(없으면 null). 발주 글은 다음 단계
}

export interface StockInput {
  boxes: StockBox[];
  counts: StockCount[];
  trades: StockTrade[]; // 무효가 아닌 발주·입고
  usageByBox: Record<string, UsageByDate>; // boxId → 날짜별 박스 할당 제출 수
  businessDays: string[]; // 박스가 한 개라도 제출된 날(종류 무관)
  today: string;
}

export interface StockRow {
  box: StockBox;
  count: StockCount | null; // 현재 기준(가장 나중에 입력한 전수조사·재조사). 없으면 아직 센 적 없음
  estimate: StockEstimate | null;
  incoming: number; // 도착 예정(장): 발주했지만 아직 입고되지 않은 수량
  burn: BurnRate | null;
  days: number | null; // 재고 일수(도착 예정 포함). 계산할 수 없으면 null
}

export const USAGE_LOOKBACK_DAYS = 45; // 소진 속도(최근 14영업일)를 평균내기 위해 최소한 읽는 달력일

export function addDaysYmd(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// 제출 기록을 읽기 시작할 날짜: 소진 속도용 lookback과, 현재 기준으로 쓰는 가장 오래된 센 날 중 더 이른 날. 센 날 이후 사용량을 모두 빼야 해서다.
export function usageSince(today: string, counts: StockCount[], boxIds: string[]): string {
  const dates = boxIds.flatMap((id) => {
    const c = latestCount(counts, id);
    return c ? [c.date] : [];
  });
  return [addDaysYmd(today, -USAGE_LOOKBACK_DAYS), ...dates].sort()[0];
}

export function buildStockRows(input: StockInput): StockRow[] {
  const days = recentBusinessDays(input.businessDays, input.today); // 오늘은 아직 덜 제출됐을 수 있어 뺀다
  return input.boxes
    .map((box): StockRow => {
      const usage = input.usageByBox[box.id] ?? {};
      const count = latestCount(input.counts, box.id);
      const trades = input.trades.filter((t) => t.boxId === box.id);
      const estimate = count ? estimateStock(count, usage, receivedSince(trades, count.at)) : null;
      const incoming = incomingStock(trades);
      const burn = burnRate(usage, days);
      return { box, count, estimate, incoming, burn, days: estimate ? stockDays(estimate.quantity, incoming, burn) : null };
    })
    // 사용을 끈 박스 종류는 재고나 사용 기록이 있을 때만 보여 준다.
    .filter((row) => row.box.isActive || row.count !== null || Object.keys(input.usageByBox[row.box.id] ?? {}).length > 0);
}
