import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchAll, mapChunks } from '@/lib/supabase/fetch-all';
import { rowsOrMissing } from '@/lib/supabase/missing-table';
import type { Database } from '@/lib/types/database';
import type { UsageByDate } from './estimate';
import { buildStockAlert, type StockAlert } from './alert';
import { liveEvents, type RawStockEvent, type StockHistoryItem } from './events';
import { buildStockRows, usageSince, type StockRow } from './overview';

// 박스 재고 화면이 쓸 데이터를 읽는다(결정: docs/decisions/2026-12-05-box-stock-revision.md).
//  - 박스 종류: 이름·묶음당 장수·사용 여부.
//  - 전수조사·재조사·발주·입고·취소: box_stock_events(0081). 이 테이블은 database.ts에 없어서 타입 없는 클라이언트로 읽고 값을 하나씩 검증한다(events.ts). 테이블이 없으면 missing으로 알린다.
//  - 사용량: 박스 할당을 제출한 박스 수를 order_date·box_id로 센다(packing_records는 재제출하면 지우고 다시 만들어 제출 시각이 바뀌므로 order_date가 기준이다).
//    box_id가 비어 있는 박스(지운 박스 종류)는 어느 재고에서 뺄 수 없어 건수만 세어 알린다.
const CHUNK = 100;
const HISTORY_LIMIT = 30;

type Client = SupabaseClient<Database>;

export interface StockData {
  rows: StockRow[];
  history: StockHistoryItem[]; // 취소되지 않은 최근 기록(최신순)
  unlinkedBoxes: number; // 센 날 이후(또는 최근) 제출 기록 중 박스 종류를 알 수 없어 재고에서 못 뺀 박스 수
  missing: string | null; // 마이그레이션이 없을 때 없는 테이블 이름
}

export async function loadStockData(supabase: Client, today: string): Promise<StockData> {
  const [{ data: boxRows, error: boxError }, events] = await Promise.all([
    supabase.from('boxes').select('id, name, is_mulbong_box, is_active, bundle_size').order('name'),
    rowsOrMissing(
      fetchAll<RawStockEvent>(
        (a, b) =>
          (supabase as unknown as SupabaseClient)
            .from('box_stock_events')
            .select('id, kind, box_id, box_name, event_date, quantity, today_deducted, bundles, bundle_size, target_id, created_at, created_by')
            .order('id')
            .range(a, b),
        '박스 재고 기록 조회 실패: ',
      ),
    ),
  ]);
  if (boxError) throw new Error(`박스 종류 조회 실패: ${boxError.message}`);
  const boxes = (boxRows ?? []).map((b) => ({ id: b.id, name: b.name, isMulbong: b.is_mulbong_box, isActive: b.is_active, bundleSize: b.bundle_size }));

  const { counts, trades, live } = liveEvents(events.rows);

  const since = usageSince(today, counts, boxes.map((b) => b.id));
  const records = await fetchAll(
    (a, b) => supabase.from('packing_records').select('id, order_date').gte('order_date', since).order('id').range(a, b),
    '박스 제출 기록 조회 실패: ',
  );
  const dateOfRecord = new Map(records.map((r) => [r.id, r.order_date]));
  const packed = await mapChunks(records.map((r) => r.id), CHUNK, (chunk) =>
    fetchAll((a, b) => supabase.from('packing_boxes').select('id, record_id, box_id').in('record_id', chunk).order('id').range(a, b), '박스 조회 실패: '),
  );

  const usageByBox: Record<string, UsageByDate> = {};
  const businessDays = new Set<string>();
  let unlinkedBoxes = 0;
  for (const box of packed) {
    const date = dateOfRecord.get(box.record_id);
    if (!date) continue;
    businessDays.add(date); // 영업일 = 박스가 한 개라도 제출된 날(종류 무관, 박스 리포트와 같은 기준)
    if (!box.box_id) {
      unlinkedBoxes += 1;
      continue;
    }
    const usage = (usageByBox[box.box_id] ??= {});
    usage[date] = (usage[date] ?? 0) + 1;
  }

  // 내역 목록에 보일 최근 기록의 입력자 이름(profiles). 이름을 못 찾으면 '알 수 없음'.
  const recent = live.slice(0, HISTORY_LIMIT);
  const actorIds = [...new Set(recent.flatMap((e) => (e.by ? [e.by] : [])))];
  const { data: profiles } = actorIds.length ? await supabase.from('profiles').select('id, display_name').in('id', actorIds) : { data: [] };
  const nameOf = new Map((profiles ?? []).map((p) => [p.id, p.display_name]));
  const history: StockHistoryItem[] = recent.map((e) => ({ id: e.id, kind: e.kind, boxName: e.boxName, at: e.at, by: (e.by && nameOf.get(e.by)) || '알 수 없음', quantity: e.quantity, bundles: e.bundles, todayDeducted: e.todayDeducted }));

  return { rows: buildStockRows({ boxes, counts, trades, usageByBox, businessDays: [...businessDays], today }), history, unlinkedBoxes, missing: events.missing };
}

// 박스 할당 화면 위에 띄울 박스 부족 알림. 박스 할당은 핵심 화면이라 재고 계산이 실패해도(마이그레이션 전 등) 화면은 열리게 알림만 건너뛴다.
export async function loadStockAlert(supabase: Client, today: string, alertDays: number): Promise<StockAlert | null> {
  try {
    const data = await loadStockData(supabase, today);
    if (data.missing) return null;
    return buildStockAlert(data.rows, alertDays, today);
  } catch (e) {
    console.error(`박스 재고 알림 계산 실패: ${e instanceof Error ? e.message : String(e)}`);
    return null;
  }
}
