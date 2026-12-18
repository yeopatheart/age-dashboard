import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchAll } from '@/lib/supabase/fetch-all';
import type { WeighingRow } from './store';

// 그날 저장한 무게 기록(되돌린 줄은 뺀다). 표가 아직 없으면 "테이블 없음" 오류가 그대로 올라가므로 rowsOrMissing으로 감싸 부른다.
// weighings는 새 표라 타입 파일에 없어서 기존 선례(박스 재고)처럼 SupabaseClient로 바꿔 읽는다.
export async function loadWeighings(supabase: unknown, orderDate: string): Promise<WeighingRow[]> {
  const db = supabase as SupabaseClient;
  return fetchAll<WeighingRow>(
    (from, to) =>
      db
        .from('weighings')
        .select('id, order_item_id, grams, box_no, manual, product_name, created_at, label_printed_at')
        .eq('order_date', orderDate)
        .is('voided_at', null)
        .order('created_at')
        .order('id')
        .range(from, to),
    '계량 기록 조회 실패: ',
  );
}
