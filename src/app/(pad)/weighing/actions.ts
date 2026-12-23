'use server';

import type { SupabaseClient } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/server';
import { requirePermission } from '@/lib/permissions/access';
import { todayKST } from '@/lib/order-date';
import { missingTable } from '@/lib/supabase/missing-table';
import { isWeighMethod, weighUnitOf, type WeighMethod } from '@/lib/weighing/lines';
import { checkBoxNo, checkGrams, checkPieces, isUuid } from '@/lib/weighing/store';

export interface SaveWeighingInput {
  id: string; // 화면이 만든 uuid: 같은 저장을 다시 보내도(재시도) 한 줄만 쌓인다
  orderItemId: string;
  grams: number;
  boxNo: number;
  manual: boolean;
  pieces: number | null; // 바구니째 잰 g 주문의 마리 수(그 밖에는 null)
}

const TABLE_MISSING = '계량 기록 표가 아직 없어요. 마이그레이션 0084_weighings.sql과 0085_weighing_g_orders.sql을 먼저 적용해 주세요.';

// 담은 무게 한 건을 저장한다. 값은 화면을 믿지 않고 서버에서 다시 검사한다:
// 오늘 주문의 살아 있는 줄(취소·미출고 아님)만 받고, 상품·고객 이름은 서버가 읽어 복사해 둔다.
export async function saveWeighing(input: SaveWeighingInput): Promise<{ error: string | null }> {
  const access = await requirePermission('weighing:view');
  if (!isUuid(input.id) || !isUuid(input.orderItemId)) return { error: '기록 번호가 맞지 않아요.' };
  const gramsError = checkGrams(input.grams);
  if (gramsError) return { error: gramsError };
  const boxError = checkBoxNo(input.boxNo);
  if (boxError) return { error: boxError };
  if (typeof input.manual !== 'boolean') return { error: '직접 입력 여부가 맞지 않아요.' };
  const piecesError = checkPieces(input.pieces);
  if (piecesError) return { error: piecesError };

  const supabase = await createClient();
  const { data: item, error: itemError } = await supabase
    .from('order_items')
    .select('id, daily_business_id, product_name_raw, quantity, unit, unshipped_quantity, change_status')
    .eq('id', input.orderItemId)
    .maybeSingle();
  if (itemError) return { error: `주문 줄을 읽지 못했어요: ${itemError.message}` };
  if (!item) return { error: '지워진 주문 줄이에요. 화면을 새로고침해 주세요.' };
  if (item.change_status === 'cancelled' || Number(item.quantity) - Number(item.unshipped_quantity ?? 0) <= 0) return { error: '취소된 주문 줄이에요. 화면을 새로고침해 주세요.' };

  if (input.pieces !== null && weighUnitOf(item.unit) !== 'kg') return { error: '마리 수는 g 주문에만 적을 수 있어요.' };

  const { data: daily, error: dailyError } = await supabase
    .from('daily_businesses')
    .select('id, business_id, order_date, display_name')
    .eq('id', item.daily_business_id)
    .maybeSingle();
  if (dailyError) return { error: `고객 카드를 읽지 못했어요: ${dailyError.message}` };
  if (!daily) return { error: '지워진 고객 카드예요. 화면을 새로고침해 주세요.' };
  if (daily.order_date !== todayKST()) return { error: '오늘 주문만 저장할 수 있어요.' };

  let customer = daily.display_name ?? '';
  if (!customer) {
    const { data: business } = await supabase.from('businesses').select('name').eq('id', daily.business_id).maybeSingle();
    customer = business?.name ?? '';
  }

  // 같은 id로 다시 오면 아무 일도 하지 않는다(재시도해도 한 줄).
  const { error } = await (supabase as unknown as SupabaseClient).from('weighings').upsert(
    {
      id: input.id,
      order_date: daily.order_date,
      order_item_id: item.id,
      daily_business_id: daily.id,
      product_name: item.product_name_raw,
      customer_name: customer,
      grams: input.grams,
      box_no: input.boxNo,
      manual: input.manual,
      pieces: input.pieces,
      created_by: access.userId,
    },
    { onConflict: 'id', ignoreDuplicates: true },
  );
  if (error) {
    if (missingTable(error.message) !== null) return { error: TABLE_MISSING };
    return { error: `저장하지 못했어요: ${error.message}` };
  }
  return { error: null };
}

// 되돌리기: 지우지 않고 되돌린 시각만 적는다. 이미 되돌렸거나 없는 기록이면 아무 일도 없다.
export async function voidWeighing(id: string): Promise<{ error: string | null }> {
  await requirePermission('weighing:view');
  if (!isUuid(id)) return { error: '기록 번호가 맞지 않아요.' };
  const supabase = (await createClient()) as unknown as SupabaseClient;
  const { data, error } = await supabase
    .from('weighings')
    .update({ voided_at: new Date().toISOString() })
    .eq('id', id)
    .is('voided_at', null)
    .select('order_item_id')
    .maybeSingle<{ order_item_id: string | null }>();
  if (error) {
    if (missingTable(error.message) !== null) return { error: TABLE_MISSING };
    return { error: `지우지 못했어요: ${error.message}` };
  }
  if (!data?.order_item_id) return { error: null }; // 저장된 적이 없거나 이미 지운 기록
  // 끝낸 g 주문 줄이었으면 남은 기록의 "끝냈다" 표시도 풀어 줄을 다시 연다.
  const { error: reopenError } = await supabase.from('weighings').update({ closes_line: false }).eq('order_item_id', data.order_item_id).eq('closes_line', true).is('voided_at', null);
  return { error: reopenError ? `기록은 지웠지만 고객을 다시 열지 못했어요: ${reopenError.message}` : null };
}

// 라벨이 프린터로 나갔다고 그 기록에 적는다(안 뽑힌 라벨을 나중에 찾는 데 쓴다). 이미 적혀 있으면 아무 일도 없다.
// 프린터로 보낸 사실만 알 수 있고, 종이가 실제로 나왔는지는 사람이 본다.
export async function markLabelPrinted(id: string): Promise<{ error: string | null }> {
  await requirePermission('weighing:view');
  if (!isUuid(id)) return { error: '기록 번호가 맞지 않아요.' };
  const supabase = await createClient();
  const { error } = await (supabase as unknown as SupabaseClient).from('weighings').update({ label_printed_at: new Date().toISOString() }).eq('id', id).is('label_printed_at', null);
  if (error) {
    if (missingTable(error.message) !== null) return { error: TABLE_MISSING };
    return { error: `라벨 출력 표시를 남기지 못했어요: ${error.message}` };
  }
  return { error: null };
}

// g 주문 고객 줄을 끝낸다: 그 줄에 담은 가장 최근 기록에 "끝냈다"고 적는다(그 기록을 되돌리면 줄이 다시 열린다).
export async function finishLine(orderItemId: string): Promise<{ error: string | null }> {
  await requirePermission('weighing:view');
  if (!isUuid(orderItemId)) return { error: '주문 줄 번호가 맞지 않아요.' };
  const supabase = (await createClient()) as unknown as SupabaseClient;
  const { data, error } = await supabase
    .from('weighings')
    .select('id')
    .eq('order_item_id', orderItemId)
    .is('voided_at', null)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(1);
  if (error) {
    if (missingTable(error.message) !== null) return { error: TABLE_MISSING };
    return { error: `끝낸 줄을 남기지 못했어요: ${error.message}` };
  }
  const last = (data as { id: string }[] | null)?.[0];
  if (!last) return { error: '담은 기록이 없어요.' };
  const { error: updateError } = await supabase.from('weighings').update({ closes_line: true }).eq('id', last.id);
  if (updateError) {
    if (missingTable(updateError.message) !== null) return { error: TABLE_MISSING };
    return { error: `끝낸 줄을 남기지 못했어요: ${updateError.message}` };
  }
  return { error: null };
}

// 상품의 계량 방식을 정한다(한 마리씩·바구니째). 다음에 이 상품을 열 때부터 그대로 쓴다.
export async function setWeighMethod(productName: string, method: WeighMethod): Promise<{ error: string | null }> {
  const access = await requirePermission('weighing:view');
  const name = typeof productName === 'string' ? productName.trim() : '';
  if (name === '' || name.length > 80) return { error: '상품 이름이 맞지 않아요.' };
  if (!isWeighMethod(method)) return { error: '계량 방식이 맞지 않아요.' };
  const supabase = (await createClient()) as unknown as SupabaseClient;
  const { error } = await supabase.from('weigh_methods').upsert({ product_name: name, method, updated_at: new Date().toISOString(), updated_by: access.userId }, { onConflict: 'product_name' });
  if (error) {
    if (missingTable(error.message) !== null) return { error: TABLE_MISSING };
    return { error: `계량 방식을 저장하지 못했어요: ${error.message}` };
  }
  return { error: null };
}
