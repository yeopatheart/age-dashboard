import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchAll } from '@/lib/supabase/fetch-all';
import { isWeighMethod, type WeighMethod } from './lines';
import type { WeighingRow } from './store';

// 그날 저장한 무게 기록(되돌린 줄은 뺀다). 표가 아직 없으면 "테이블 없음" 오류가 그대로 올라가므로 rowsOrMissing으로 감싸 부른다.
// weighings는 새 표라 타입 파일에 없어서 기존 선례(박스 재고)처럼 SupabaseClient로 바꿔 읽는다.
export async function loadWeighings(supabase: unknown, orderDate: string): Promise<WeighingRow[]> {
  const db = supabase as SupabaseClient;
  return fetchAll<WeighingRow>(
    (from, to) =>
      db
        .from('weighings')
        .select('id, order_item_id, grams, box_no, manual, pieces, closes_line, product_name, customer_name, created_at, label_printed_at, edited_at')
        .eq('order_date', orderDate)
        .is('voided_at', null)
        .order('created_at')
        .order('id')
        .range(from, to),
    '계량 기록 조회 실패: ',
  );
}

// 상품마다 정해 둔 계량 방식(한 마리씩·바구니째). 표가 아직 없으면 rowsOrMissing으로 감싸 부른다.
export async function loadWeighMethods(supabase: unknown): Promise<Record<string, WeighMethod>> {
  const db = supabase as SupabaseClient;
  const rows = await fetchAll<{ product_name: string; method: string }>(
    (from, to) => db.from('weigh_methods').select('product_name, method').order('product_name').range(from, to),
    '계량 방식 조회 실패: ',
  );
  const methods: Record<string, WeighMethod> = {};
  for (const row of rows) if (isWeighMethod(row.method)) methods[row.product_name] = row.method;
  return methods;
}
