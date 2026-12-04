// box_stock_events(0081) 행을 화면 계산이 쓰는 모양으로 정리한다. DB 행은 jsonb·nullable이라 하나씩 검증하고, 무효(void) 처리된 사건은 뺀다.
import type { StockCount } from './estimate.ts'; // 상대 경로+.ts: 단위 테스트(node --test)가 @ 별칭을 못 푼다
import type { StockTrade } from './trade.ts';

export interface RawStockEvent {
  id: string;
  kind: string;
  box_id: string | null;
  box_name: string;
  event_date: string;
  quantity: number | null;
  today_deducted: boolean | null;
  bundles: number | null;
  bundle_size: number | null;
  target_id: string | null;
  created_at: string;
  created_by: string | null;
}

export type LiveKind = 'count' | 'order' | 'receipt';

export interface LiveEvent {
  id: string;
  kind: LiveKind;
  boxName: string;
  at: string;
  by: string | null; // 입력한 사람 id
  quantity: number;
  bundles: number | null;
  todayDeducted: boolean | null;
}

// 내역 목록(화면)에 보여 주는 한 줄. by는 입력한 사람 이름이다.
export interface StockHistoryItem {
  id: string;
  kind: LiveKind;
  boxName: string;
  at: string;
  by: string;
  quantity: number;
  bundles: number | null;
  todayDeducted: boolean | null;
}

export interface LiveEvents {
  counts: StockCount[];
  trades: StockTrade[];
  live: LiveEvent[]; // 무효가 아닌 전수조사·발주·입고, 최신순(내역 목록용)
}

const isLiveKind = (kind: string): kind is LiveKind => kind === 'count' || kind === 'order' || kind === 'receipt';

export function liveEvents(rows: RawStockEvent[]): LiveEvents {
  const voided = new Set(rows.flatMap((r) => (r.kind === 'void' && r.target_id ? [r.target_id] : [])));
  const counts: StockCount[] = [];
  const trades: StockTrade[] = [];
  const live: LiveEvent[] = [];
  for (const r of rows) {
    if (!isLiveKind(r.kind) || voided.has(r.id) || typeof r.quantity !== 'number') continue;
    if (r.kind === 'count') {
      if (!r.box_id || typeof r.today_deducted !== 'boolean') continue;
      counts.push({ boxId: r.box_id, date: r.event_date, at: r.created_at, quantity: r.quantity, todayDeducted: r.today_deducted, voided: false });
    } else {
      if (!r.box_id || typeof r.bundles !== 'number') continue;
      trades.push({ id: r.id, boxId: r.box_id, kind: r.kind, at: r.created_at, quantity: r.quantity, bundles: r.bundles });
    }
    live.push({ id: r.id, kind: r.kind, boxName: r.box_name, at: r.created_at, by: r.created_by, quantity: r.quantity, bundles: r.bundles, todayDeducted: r.today_deducted });
  }
  live.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : a.id < b.id ? 1 : -1));
  return { counts, trades, live };
}

// "12/05 10:32"(한국 시간)
export function stockTimeText(iso: string): string {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Seoul', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(iso));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('month')}/${get('day')} ${get('hour')}:${get('minute')}`;
}
