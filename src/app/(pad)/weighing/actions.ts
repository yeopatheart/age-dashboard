'use server';

import type { SupabaseClient } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/server';
import { requirePermission } from '@/lib/permissions/access';
import { todayKST } from '@/lib/order-date';
import { missingTable } from '@/lib/supabase/missing-table';
import { isWeighMethod, weighUnitOf, type WeighMethod } from '@/lib/weighing/lines';
import { checkBoxNo, checkFish, checkGrams, checkPieces, isUuid } from '@/lib/weighing/store';

export interface SaveWeighingInput {
  id: string; // 화면이 만든 uuid: 같은 저장을 다시 보내도(재시도) 한 줄만 쌓인다
  orderItemId: string;
  grams: number;
  boxNo: number;
  manual: boolean;
  pieces: number | null; // 바구니째 잰 g 주문의 마리 수(그 밖에는 null)
  fish: number | null; // 마리 수 주문을 잴 때 이 무게에 든 마리 수(무게 주문은 null)
}

const TABLE_MISSING = '계량 기록 표가 아직 없어요. 마이그레이션 0084~0087(0084_weighings.sql, 0085_weighing_g_orders.sql, 0086_weighing_edits.sql, 0087_weighing_shortage.sql)을 먼저 적용해 주세요.';

// 무게를 담을 주문 줄을 읽어 검사한다: 오늘 주문의 살아 있는 줄(취소·미출고 아님)만 받고, 기록에 복사해 둘 상품·고객 이름도 함께 돌려준다.
async function readTarget(supabase: Awaited<ReturnType<typeof createClient>>, orderItemId: string) {
  const fail = (error: string) => ({ target: null, error });
  const { data: item, error: itemError } = await supabase
    .from('order_items')
    .select('id, daily_business_id, product_name_raw, quantity, unit, unshipped_quantity, change_status')
    .eq('id', orderItemId)
    .maybeSingle();
  if (itemError) return fail(`주문 줄을 읽지 못했어요: ${itemError.message}`);
  if (!item) return fail('지워진 주문 줄이에요. 화면을 새로고침해 주세요.');
  if (item.change_status === 'cancelled' || Number(item.quantity) - Number(item.unshipped_quantity ?? 0) <= 0) return fail('취소된 주문 줄이에요. 화면을 새로고침해 주세요.');

  const { data: daily, error: dailyError } = await supabase
    .from('daily_businesses')
    .select('id, business_id, order_date, display_name')
    .eq('id', item.daily_business_id)
    .maybeSingle();
  if (dailyError) return fail(`고객 카드를 읽지 못했어요: ${dailyError.message}`);
  if (!daily) return fail('지워진 고객 카드예요. 화면을 새로고침해 주세요.');
  if (daily.order_date !== todayKST()) return fail('오늘 주문만 저장할 수 있어요.');

  let customer = daily.display_name ?? '';
  if (!customer) {
    const { data: business } = await supabase.from('businesses').select('name').eq('id', daily.business_id).maybeSingle();
    customer = business?.name ?? '';
  }
  return {
    target: {
      orderDate: daily.order_date,
      unit: weighUnitOf(item.unit),
      columns: { order_item_id: item.id, daily_business_id: daily.id, product_name: item.product_name_raw, customer_name: customer },
    },
    error: null,
  };
}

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
  const piecesError = checkPieces(input.pieces) ?? checkFish(input.fish);
  if (piecesError) return { error: piecesError };

  const supabase = await createClient();
  const { target, error: targetError } = await readTarget(supabase, input.orderItemId);
  if (!target) return { error: targetError };
  if (input.pieces !== null && target.unit !== 'kg') return { error: '마리 수는 g 주문에만 적을 수 있어요.' };

  // 같은 id로 다시 오면 아무 일도 하지 않는다(재시도해도 한 줄).
  const { error } = await (supabase as unknown as SupabaseClient).from('weighings').upsert(
    {
      id: input.id,
      order_date: target.orderDate,
      ...target.columns,
      grams: input.grams,
      box_no: input.boxNo,
      manual: input.manual,
      pieces: input.pieces,
      fish_count: input.fish,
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
  return { error: await reopenLine(supabase, data.order_item_id) };
}

// 기록 하나를 같은 상품의 다른 고객 줄로 옮긴다. 원래 줄이 끝낸 g 주문이었으면 다시 연다.
export async function moveWeighing(id: string, orderItemId: string, boxNo: number): Promise<{ error: string | null }> {
  await requirePermission('weighing:view');
  if (!isUuid(id) || !isUuid(orderItemId)) return { error: '기록 번호가 맞지 않아요.' };
  const boxError = checkBoxNo(boxNo);
  if (boxError) return { error: boxError };
  const supabase = await createClient();
  const db = supabase as unknown as SupabaseClient;
  const { data: record, error: readError } = await db
    .from('weighings')
    .select('order_item_id, product_name, order_date, pieces')
    .eq('id', id)
    .is('voided_at', null)
    .maybeSingle<{ order_item_id: string | null; product_name: string; order_date: string; pieces: number | null }>();
  if (readError) return { error: missingTable(readError.message) !== null ? TABLE_MISSING : `기록을 읽지 못했어요: ${readError.message}` };
  if (!record) return { error: '지워졌거나 저장되지 않은 기록이에요.' };
  const { target, error: targetError } = await readTarget(supabase, orderItemId);
  if (!target) return { error: targetError };
  if (record.order_date !== target.orderDate) return { error: '오늘 기록만 옮길 수 있어요.' };
  if (record.product_name.trim() !== target.columns.product_name.trim()) return { error: '같은 상품의 고객에게만 옮길 수 있어요.' };
  if (record.pieces !== null && target.unit !== 'kg') return { error: '마리 수는 g 주문에만 적을 수 있어요.' };
  const { error } = await db
    .from('weighings')
    .update({ ...target.columns, box_no: boxNo, closes_line: false, edited_at: new Date().toISOString() })
    .eq('id', id)
    .is('voided_at', null);
  if (error) return { error: missingTable(error.message) !== null ? TABLE_MISSING : `옮기지 못했어요: ${error.message}` };
  return { error: record.order_item_id ? await reopenLine(db, record.order_item_id) : null };
}

// 두 기록의 무게를 맞바꾼다. 두 줄이 한 번에 바뀌도록 DB 함수로 한다(마이그레이션 0086).
export async function swapWeighings(aId: string, bId: string): Promise<{ error: string | null }> {
  await requirePermission('weighing:view');
  if (!isUuid(aId) || !isUuid(bId) || aId === bId) return { error: '서로 다른 두 기록을 골라야 해요.' };
  const db = (await createClient()) as unknown as SupabaseClient;
  const { error } = await db.rpc('swap_weighings', { p_a: aId, p_b: bId });
  if (!error) return { error: null };
  return { error: missingTable(error.message) !== null ? TABLE_MISSING : error.message };
}

// 끝낸 g 주문 줄을 다시 연다: 남은 기록의 "끝냈다" 표시를 푼다.
async function reopenLine(db: SupabaseClient, orderItemId: string): Promise<string | null> {
  const { error } = await db.from('weighings').update({ closes_line: false }).eq('order_item_id', orderItemId).eq('closes_line', true).is('voided_at', null);
  return error ? `고객을 다시 열지 못했어요: ${error.message}` : null;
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

// 물량이 모자라 주문보다 적게 주기로 한 줄을 정하거나 되돌린다. 계량 화면에만 쓰고 실제 주문과 정산은 바꾸지 않는다.
// allowed: 줄 수 있는 양(마리 수 주문은 마리, 무게 주문은 g). null이면 주문대로 되돌린다.
export async function saveShortages(orderDate: string, entries: { itemId: string; allowed: number | null }[]): Promise<{ error: string | null }> {
  const access = await requirePermission('weighing:view');
  if (orderDate !== todayKST()) return { error: '오늘 주문만 바꿀 수 있어요.' };
  if (!Array.isArray(entries) || entries.length === 0 || entries.length > 500) return { error: '바꿀 고객이 맞지 않아요.' };
  if (!entries.every((e) => isUuid(e.itemId) && (e.allowed === null || (Number.isInteger(e.allowed) && e.allowed >= 0 && e.allowed <= 10_000_000)))) return { error: '줄 수 있는 양이 맞지 않아요.' };
  const db = (await createClient()) as unknown as SupabaseClient;
  const fail = (message: string) => ({ error: missingTable(message) !== null ? TABLE_MISSING : `물량을 저장하지 못했어요: ${message}` });
  const cut = entries.filter((e) => e.allowed !== null);
  if (cut.length > 0) {
    const now = new Date().toISOString();
    const { error } = await db.from('weigh_shortages').upsert(cut.map((e) => ({ order_item_id: e.itemId, order_date: orderDate, allowed: e.allowed, updated_at: now, updated_by: access.userId })), { onConflict: 'order_item_id' });
    if (error) return fail(error.message);
  }
  const back = entries.filter((e) => e.allowed === null).map((e) => e.itemId);
  if (back.length > 0) {
    const { error } = await db.from('weigh_shortages').delete().in('order_item_id', back);
    if (error) return fail(error.message);
  }
  return { error: null };
}
