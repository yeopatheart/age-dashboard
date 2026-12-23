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
        .select('id, order_item_id, grams, box_no, manual, pieces, fish_count, closes_line, product_name, customer_name, created_at, label_printed_at, edited_at')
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

// 물량이 모자라 주문보다 적게 주기로 한 줄(주문 줄 id → 줄 수 있는 양).
export async function loadShortages(supabase: unknown, orderDate: string): Promise<Record<string, number>> {
  const db = supabase as SupabaseClient;
  const rows = await fetchAll<{ order_item_id: string; allowed: number }>(
    (from, to) => db.from('weigh_shortages').select('order_item_id, allowed').eq('order_date', orderDate).order('order_item_id').range(from, to),
    '물량 부족 조회 실패: ',
  );
  return Object.fromEntries(rows.map((r) => [r.order_item_id, r.allowed]));
}

// 상품 관리에서 중량 측정을 끈 상품 이름. 상품 목록에 없는 이름은 재는 상품으로 본다(말없이 빠지지 않게).
export async function loadUnweighed(supabase: unknown): Promise<string[]> {
  const db = supabase as SupabaseClient;
  const rows = await fetchAll<{ name: string }>((from, to) => db.from('products').select('name').eq('needs_weighing', false).order('id').range(from, to), '중량 측정 설정 조회 실패: ');
  return rows.map((r) => r.name);
}
