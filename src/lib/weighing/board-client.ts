import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchAll } from '@/lib/supabase/fetch-all';
import type { WeighedPart } from './session';

export interface BoardWeighings {
  records: Map<string, WeighedPart[]>; // 주문 줄 id → 담은 기록(담은 순서)
  shortages: Record<string, number>; // 물량이 모자라 줄 수 있는 양
  count: number; // 읽은 기록 수. 안전 주기에서 바뀌었는지 가늠한다
}

interface Row {
  order_item_id: string | null;
  grams: number;
  pieces: number | null;
  fish_count: number | null;
  closes_line: boolean;
}

// 칠판이 쓰는 값만 읽는다: 켜 둔 기기마다 무게를 담을 때마다 다시 받는다.
export async function fetchBoardWeighings(supabase: unknown, date: string): Promise<BoardWeighings> {
  const db = supabase as SupabaseClient; // weighings는 새 표라 타입 파일에 없다
  const [rows, cuts] = await Promise.all([
    fetchAll<Row>((a, b) => db.from('weighings').select('order_item_id, grams, pieces, fish_count, closes_line').eq('order_date', date).is('voided_at', null).order('created_at').order('id').range(a, b), '계량 기록 조회 실패: '),
    fetchAll<{ order_item_id: string; allowed: number }>((a, b) => db.from('weigh_shortages').select('order_item_id, allowed').eq('order_date', date).order('order_item_id').range(a, b), '물량 부족 조회 실패: '),
  ]);
  const records = new Map<string, WeighedPart[]>();
  for (const r of rows) {
    if (!r.order_item_id) continue;
    const part: WeighedPart = { itemId: r.order_item_id, grams: r.grams, pieces: r.pieces, fish: r.fish_count === null ? null : Number(r.fish_count), closes: r.closes_line };
    const list = records.get(r.order_item_id);
    if (list) list.push(part);
    else records.set(r.order_item_id, [part]);
  }
  return { records, shortages: Object.fromEntries(cuts.map((c) => [c.order_item_id, c.allowed])), count: rows.length };
}

// 지금 기록이 몇 건인지만 센다(줄은 받지 않는다). 읽지 못하면 null.
export async function countBoardWeighings(supabase: unknown, date: string): Promise<number | null> {
  const { count, error } = await (supabase as SupabaseClient).from('weighings').select('id', { count: 'exact', head: true }).eq('order_date', date).is('voided_at', null);
  return error ? null : count;
}
