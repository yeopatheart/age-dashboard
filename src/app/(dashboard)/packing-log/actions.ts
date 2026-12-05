'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { loadAppSettings } from '@/lib/settings-server';
import { editableDateError, todayKST } from '@/lib/order-date';
import { assignToBoxes, trainModel, type PackingItem } from '@/lib/packing/model';
import { emptyBoxesAllowed, emptyBoxMessage, firstEmptyBoxIndex } from '@/lib/packing/box-rules';
import { excludedReason } from '@/lib/packing/excluded-items';
import { compareWithRecommendation, getTodayModel, orderSignature } from '@/lib/packing/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { requirePermission } from '@/lib/permissions/access';
import { normalizeMergeGroups } from '@/lib/box-merge';
import { missingTable } from '@/lib/supabase/missing-table';
import { HISTORY_KEEP_DAYS, dimsText, parseSnapshot, snapshotOfRecord, snapshotOfSubmission, type HistoryEventKind, type HistorySnapshot } from '@/lib/packing/history';
import { loadPackingRows } from '@/lib/packing/load-rows';
import type { PackingBoxType, PackingBusiness } from '@/lib/packing/types';
import type { Database } from '@/lib/types/database';

export interface PackingSubmission {
  dailyBusinessId: string;
  boxes: { boxId: string; items: { orderItemId: string; quantity: number }[] }[];
  // 선택 입력: 상품별 실측 중량(kg). 값이 없으면(null) 건드리지 않는다.
  weights: Record<string, number | null>;
  // 상품 배치를 사람이 직접 확인했는지(상세 수정). 박스가 1개면 배치가 자명하므로 항상 확인된 것으로 저장한다.
  itemsVerified: boolean;
  // 합포장 묶음(박스 순번). 값이 있을 때만 저장한다 — 화면에서 합포장을 건드리지 않았으면 보내지 않아 다른 곳(라벨 영역)에서 바꾼 묶음을 덮어쓰지 않는다.
  mergeGroups?: number[][];
}

const EPSILON = 0.0001;

// 박스 기록 제출. 화면에서 작성하는 동안에는 아무것도 저장하지 않고, 제출할 때 업체·일자 단위로 한 번에
// 저장한다(이미 제출한 업체를 다시 제출하면 이전 기록을 대체한다). 박스·상품 정보는 이 시점 값을 복사해서
// 남긴다 — 박스 추천 모델의 학습 데이터라서 나중에 주문이나 박스 정보가 바뀌어도 변하면 안 된다.
export async function submitPacking(input: PackingSubmission): Promise<{ error: string | null }> {
  const access = await requirePermission('packing:submit');
  const supabase = await createClient();
  const userId = access.userId;

  if (input.boxes.length === 0) return { error: '박스를 하나 이상 추가해주세요.' };

  const { data: daily } = await supabase
    .from('daily_businesses')
    .select('id, order_date, business_id, terminal_id, box_link_id, merge_groups')
    .eq('id', input.dailyBusinessId)
    .maybeSingle();
  if (!daily) return { error: '업체 주문을 찾지 못했습니다.' };
  const dateError = editableDateError(daily.order_date, (await loadAppSettings(supabase)).allowPastOrderEdit, { allowTomorrow: true }); // 박스 할당은 내일 주문까지 미리 할 수 있다
  if (dateError) return { error: dateError };

  const [{ data: business }, { data: items }, { data: boxRows }] = await Promise.all([
    supabase.from('businesses').select('name').eq('id', daily.business_id).maybeSingle(),
    supabase
      .from('order_items')
      .select('id, product_name_raw, unit, quantity, secondary_weight_kg, size_request, is_mulbong, change_status, unshipped_quantity')
      .eq('daily_business_id', daily.id),
    supabase
      .from('boxes')
      .select('id, name, inner_width_cm, inner_depth_cm, inner_height_cm, is_mulbong_box')
      .in('id', [...new Set(input.boxes.map((b) => b.boxId))]),
  ]);

  // 주문 상품이 모두 취소된 고객사는 박스 할당이 필요 없다.
  if ((items ?? []).length > 0 && (items ?? []).every((i) => i.change_status === 'cancelled')) return { error: '주문이 모두 취소된 고객사라 박스를 할당할 수 없습니다.' };

  // 담아야 할 수량 = 주문 − 미출고. 전량 미출고인 상품은 대상에서 뺀다.
  const liveItems = (items ?? [])
    .filter((i) => i.change_status !== 'cancelled')
    .map((i) => ({ ...i, quantity: Number(i.quantity) - Number(i.unshipped_quantity ?? 0) }))
    .filter((i) => i.quantity > EPSILON);
  const itemById = new Map(liveItems.map((i) => [i.id, i]));
  const boxById = new Map((boxRows ?? []).map((b) => [b.id, b]));

  // 빈 박스는 막는다. 단, 담을 상품이 없고 수량 미정 상품만 있는 고객사는 빈 박스로 제출할 수 있다(라벨을 붙일 박스는 실제로 있다).
  const undecidedCount = (items ?? []).filter((i) => i.change_status !== 'cancelled' && excludedReason(Number(i.quantity), i.unit, Number(i.unshipped_quantity ?? 0)) === 'undecided').length;
  const emptyAt = firstEmptyBoxIndex(input.boxes);
  if (emptyAt >= 0 && !emptyBoxesAllowed(liveItems.length, undecidedCount)) return { error: emptyBoxMessage(emptyAt) };

  // 모든 상품이 빠짐없이, 수량이 정확히 맞게 담겼는지 서버에서도 다시 확인한다.
  const placed = new Map<string, number>();
  for (const box of input.boxes) {
    if (!boxById.has(box.boxId)) return { error: '존재하지 않는 박스가 포함돼 있습니다.' };
    for (const it of box.items) {
      if (!itemById.has(it.orderItemId)) return { error: '이 업체의 주문에 없는 상품이 포함돼 있습니다.' };
      if (!(it.quantity > 0)) return { error: '담은 수량은 0보다 커야 합니다.' };
      placed.set(it.orderItemId, (placed.get(it.orderItemId) ?? 0) + it.quantity);
    }
  }
  for (const item of liveItems) {
    if (Math.abs((placed.get(item.id) ?? 0) - Number(item.quantity)) > EPSILON) {
      return { error: `'${item.product_name_raw}'의 수량이 주문과 맞지 않습니다. 모든 상품을 빠짐없이 담아주세요.` };
    }
  }

  const [{ data: terminal }, { data: products }] = await Promise.all([
    // 그날 카드의 터미널(고객사 기본 터미널과 다를 수 있다)
    daily.terminal_id ? supabase.from('terminals').select('name').eq('id', daily.terminal_id).maybeSingle() : Promise.resolve({ data: null }),
    supabase.from('products').select('name, needs_mulbong').in('name', [...new Set(liveItems.map((i) => i.product_name_raw))]),
  ]);
  const needsMulbong = new Map((products ?? []).map((p) => [p.name, p.needs_mulbong]));

  // 박스 추천 shadow test: 제출 시점의 주문 내용에 대한 추천과 현장 결과를 비교해 함께 남긴다.
  const signature = orderSignature(
    liveItems.map((i) => ({
      id: i.id,
      name: i.product_name_raw,
      unit: i.unit,
      quantity: i.quantity,
      mulbongFlag: i.is_mulbong || (needsMulbong.get(i.product_name_raw) ?? false),
    })),
  );
  const comparison = await compareWithRecommendation(
    supabase,
    daily.id,
    signature,
    input.boxes.map((box) => ({
      boxId: box.boxId,
      boxName: boxById.get(box.boxId)!.name,
      isMulbongBox: boxById.get(box.boxId)!.is_mulbong_box,
      items: box.items.map((it) => ({ orderItemId: it.orderItemId, quantity: it.quantity })),
    })),
  );

  // 이전 제출 기록은 지우고 새로 만든다(하위 박스·상품은 cascade로 함께 삭제). 카드당 기록은 하나(unique)라 새 기록을 먼저 만들 수 없다.
  // 그래서 지우기 전에 이전 기록을 읽어 두고, 새 저장이 중간에 실패하면 되돌려 넣는다(되돌리지 않으면 이미 제출·출력한 카드가 "미제출"이 된다).
  const previous = await snapshotPackingRecord(supabase, daily.id);
  if ('error' in previous) return { error: previous.error };
  const { error: deleteError } = await supabase.from('packing_records').delete().eq('daily_business_id', daily.id);
  if (deleteError) return { error: `이전 박스 기록을 바꾸지 못했습니다: ${deleteError.message}` };

  const { data: record, error: recordError } = await supabase
    .from('packing_records')
    .insert({
      daily_business_id: daily.id,
      order_date: daily.order_date,
      business_name: business?.name ?? '',
      terminal_name: terminal?.name ?? null,
      submitted_by: userId,
      order_signature: signature,
      items_verified: input.boxes.length === 1 || input.itemsVerified,
      ...comparison,
    })
    .select('id')
    .single();
  if (recordError || !record) return restorePrevious(supabase, previous.snapshot, null, recordError?.message ?? '박스 할당을 저장하지 못했습니다.');

  const rollback = (message: string) => restorePrevious(supabase, previous.snapshot, record.id, message);

  const { data: createdBoxes, error: boxError } = await supabase
    .from('packing_boxes')
    .insert(
      input.boxes.map((box, position) => {
        const b = boxById.get(box.boxId)!;
        return {
          record_id: record.id,
          box_id: b.id,
          position,
          box_name: b.name,
          inner_width_cm: b.inner_width_cm,
          inner_depth_cm: b.inner_depth_cm,
          inner_height_cm: b.inner_height_cm,
          is_mulbong_box: b.is_mulbong_box,
        };
      }),
    )
    .select('id, position');
  if (boxError || !createdBoxes) return rollback(boxError?.message ?? '박스를 저장하지 못했습니다.');
  const boxIdByPosition = new Map(createdBoxes.map((b) => [b.position, b.id]));

  const itemRows = input.boxes.flatMap((box, position) =>
    box.items.map((it) => {
      const item = itemById.get(it.orderItemId)!;
      return {
        packing_box_id: boxIdByPosition.get(position)!,
        order_item_id: item.id,
        product_name: item.product_name_raw,
        unit: item.unit,
        quantity: it.quantity,
        secondary_weight_kg: item.secondary_weight_kg,
        size_request: item.size_request,
        is_mulbong: item.is_mulbong,
        needs_mulbong: needsMulbong.get(item.product_name_raw) ?? false,
      };
    }),
  );
  // 빈 박스만 제출하는 경우(수량 미정 상품뿐인 고객사)에는 넣을 줄이 없다.
  if (itemRows.length > 0) {
    const { error: itemError } = await supabase.from('packing_box_items').insert(itemRows);
    if (itemError) return rollback(itemError.message);
  }

  // 실측 중량(선택 입력)
  const weightUpdates = Object.entries(input.weights)
    .filter(([id]) => itemById.has(id))
    .map(([id, kg]) => supabase.from('order_items').update({ measured_weight_kg: kg }).eq('id', id));
  const weightResults = await Promise.all(weightUpdates);
  const weightError = weightResults.find((r) => r.error)?.error;
  if (weightError) return rollback(weightError.message);

  // daily_businesses.total_boxes(운영 시간 리포트의 박스 수 등이 읽는다)를 제출한 박스 수에 맞춰 둔다.
  // 합포장은 화면에서 건드렸을 때만 함께 저장한다(박스 수를 넘는 번호는 뺀다).
  const dailyUpdate: { total_boxes: number; merge_groups?: number[][] } = { total_boxes: input.boxes.length };
  if (input.mergeGroups !== undefined) dailyUpdate.merge_groups = normalizeMergeGroups(input.mergeGroups, input.boxes.length);
  await supabase.from('daily_businesses').update(dailyUpdate).eq('id', daily.id);
  // 고객사 간 합포장(0072)은 각 고객 1박스일 때만 성립한다. 박스 수가 1이 아니게 되면 두 카드의 연결을 함께 푼다.
  if (daily.box_link_id && input.boxes.length !== 1) await supabase.rpc('unlink_box_pair', { p_id: daily.id });

  // 제출 이력(0055): 재제출하면 위에서 packing_records를 지우고 다시 만들기 때문에, 제출마다 한 줄씩 따로 쌓아 둔다(재제출 횟수·최초 제출 때의 추천 적중 등).
  // 리포트용 기록이라 실패해도 현장 제출을 막지 않는다 — 서버 로그에만 남기고, 마이그레이션 전(테이블 없음)에는 조용히 건너뛴다.
  const { error: eventError } = await supabase.from('packing_submit_events').insert({
    daily_business_id: daily.id,
    order_date: daily.order_date,
    business_name: business?.name ?? '',
    terminal_name: terminal?.name ?? null,
    submitted_by: userId,
    box_count: input.boxes.length,
    items_verified: input.boxes.length === 1 || input.itemsVerified,
    order_signature: signature,
    ...comparison,
  });
  if (eventError && missingTable(eventError.message) === null) console.error(`박스 제출 이력 저장 실패: ${eventError.message}`);

  // 박스 할당 이력(0080): 이 제출의 구성 전체를 남긴다. 합포장은 화면에서 건드렸을 때만 input에 있으므로, 없으면 저장돼 있던 묶음이 그대로다.
  await recordAssignHistory(supabase, {
    dailyBusinessId: daily.id,
    orderDate: daily.order_date,
    businessName: business?.name ?? '',
    event: 'submit',
    userId,
    snapshot: snapshotOfSubmission({
      boxes: input.boxes.map((box) => {
        const b = boxById.get(box.boxId)!;
        return {
          name: b.name,
          dims: dimsText(b.inner_width_cm, b.inner_depth_cm, b.inner_height_cm),
          isMulbong: b.is_mulbong_box,
          items: box.items.map((it) => {
            const item = itemById.get(it.orderItemId)!;
            return { productName: item.product_name_raw, unit: item.unit, quantity: it.quantity };
          }),
        };
      }),
      mergeGroups: input.mergeGroups ?? daily.merge_groups,
      itemsVerified: input.boxes.length === 1 || input.itemsVerified,
    }),
  });

  // 박스 수가 줄었으면 번호가 넘는 옛 라벨 행을 정리한다(남겨 두면 상차 현황이 "2/3"에서 멈춘다 — 상차 화면은 라벨 행 수로 센다).
  // 이전 제출 기록이 없어도 한다: 기록을 삭제한 뒤 박스를 줄여 다시 제출하면 기록은 없지만 옛 라벨 행은 남아 있다(2026-11-15 점검 B-1).
  const { error: staleLabelError } = await supabase.from('box_labels').delete().eq('daily_business_id', daily.id).gt('seq', input.boxes.length);
  if (staleLabelError) console.error(`남은 라벨 정리 실패: ${staleLabelError.message}`);

  revalidatePath('/packing-log');
  revalidatePath('/dashboard');
  return { error: null };
}

type PackingClient = Awaited<ReturnType<typeof createClient>>;
interface PackingSnapshot {
  record: Database['public']['Tables']['packing_records']['Row'];
  boxes: Database['public']['Tables']['packing_boxes']['Row'][];
  items: Database['public']['Tables']['packing_box_items']['Row'][];
}

// 카드의 이전 제출 기록(박스·상품 포함)을 읽어 둔다. 기록이 없으면 snapshot은 null.
async function snapshotPackingRecord(supabase: PackingClient, dailyBusinessId: string): Promise<{ snapshot: PackingSnapshot | null } | { error: string }> {
  const { data: record, error } = await supabase.from('packing_records').select('*').eq('daily_business_id', dailyBusinessId).maybeSingle();
  if (error) return { error: `이전 박스 기록을 읽지 못했습니다: ${error.message}` };
  if (!record) return { snapshot: null };
  const { data: boxes, error: boxError } = await supabase.from('packing_boxes').select('*').eq('record_id', record.id);
  if (boxError) return { error: `이전 박스 기록을 읽지 못했습니다: ${boxError.message}` };
  const boxIds = (boxes ?? []).map((b) => b.id);
  const { data: items, error: itemError } = boxIds.length ? await supabase.from('packing_box_items').select('*').in('packing_box_id', boxIds) : { data: [], error: null };
  if (itemError) return { error: `이전 박스 기록을 읽지 못했습니다: ${itemError.message}` };
  return { snapshot: { record, boxes: boxes ?? [], items: items ?? [] } };
}

// 새 저장이 실패했을 때: 만들다 만 새 기록을 지우고 이전 기록을 같은 id로 되돌려 넣는다. 되돌리기까지 실패하면 그 사실을 알린다.
async function restorePrevious(supabase: PackingClient, snapshot: PackingSnapshot | null, newRecordId: string | null, message: string): Promise<{ error: string }> {
  if (newRecordId) await supabase.from('packing_records').delete().eq('id', newRecordId);
  if (!snapshot) return { error: message };
  const failures: string[] = [];
  const { error: recordError } = await supabase.from('packing_records').insert(snapshot.record);
  if (recordError) failures.push(recordError.message);
  else {
    if (snapshot.boxes.length > 0) {
      const { error } = await supabase.from('packing_boxes').insert(snapshot.boxes);
      if (error) failures.push(error.message);
    }
    if (snapshot.items.length > 0) {
      const { error } = await supabase.from('packing_box_items').insert(snapshot.items);
      if (error) failures.push(error.message);
    }
  }
  if (failures.length > 0) {
    console.error('[submitPacking] restore failed', failures);
    return { error: `${message} (이전 제출 기록도 되돌리지 못했습니다. 같은 내용으로 다시 제출해 주세요.)` };
  }
  return { error: `${message} — 이전 제출 기록은 그대로 유지했습니다.` };
}

// 수정 중인 박스 구성(박스 종류 목록)에 상품을 모델 규칙으로 자동으로 나눠 담은 결과를 돌려준다. 저장은 하지 않는다.
// 반환 순서는 입력 boxIds 순서와 같다.
export async function assignItemsToBoxes(input: {
  dailyBusinessId: string;
  boxIds: string[];
}): Promise<{ error: string | null; boxes: { items: { orderItemId: string; quantity: number }[] }[] }> {
  await requirePermission('packing:submit');
  const fail = (error: string) => ({ error, boxes: [] });
  if (input.boxIds.length === 0 || input.boxIds.length > 60) return fail('박스 개수가 올바르지 않습니다.');

  const supabase = await createClient();
  const [{ data: items }, { data: boxRows }] = await Promise.all([
    supabase
      .from('order_items')
      .select('id, product_name_raw, unit, quantity, is_mulbong, change_status, unshipped_quantity')
      .eq('daily_business_id', input.dailyBusinessId),
    supabase.from('boxes').select('id, name, is_mulbong_box').in('id', [...new Set(input.boxIds)]),
  ]);
  const boxById = new Map((boxRows ?? []).map((b) => [b.id, b]));
  const chosen = input.boxIds.map((id) => boxById.get(id));
  if (chosen.some((b) => !b)) return fail('존재하지 않는 박스가 포함돼 있습니다.');

  const liveItems = (items ?? [])
    .filter((i) => i.change_status !== 'cancelled')
    .map((i) => ({ ...i, quantity: Number(i.quantity) - Number(i.unshipped_quantity ?? 0) }))
    .filter((i) => i.quantity > EPSILON);
  const { data: products } = await supabase
    .from('products')
    .select('name, needs_mulbong')
    .in('name', [...new Set(liveItems.map((i) => i.product_name_raw))]);
  const needsMulbong = new Map((products ?? []).map((p) => [p.name, p.needs_mulbong]));
  const packingItems: PackingItem[] = liveItems.map((i) => ({
    name: i.product_name_raw,
    unit: i.unit,
    quantity: i.quantity,
    mulbongFlag: i.is_mulbong || (needsMulbong.get(i.product_name_raw) ?? false),
  }));

  // 모델을 못 불러와도(저장 실패 등) 기본 규칙으로 배정할 수 있게 빈 모델로 대신한다.
  const model = (await getTodayModel(supabase, todayKST())) ?? trainModel([], { version: 'fallback', trainedAt: new Date().toISOString() });
  const assigned = assignToBoxes(
    model,
    packingItems,
    chosen.map((b) => ({ boxName: b!.name, isMulbongBox: b!.is_mulbong_box })),
  );
  return {
    error: null,
    boxes: assigned.map((a) => ({ items: a.items.map((it) => ({ orderItemId: liveItems[it.index].id, quantity: it.quantity })) })),
  };
}

export async function deletePackingRecord(dailyBusinessId: string): Promise<{ error: string | null }> {
  const access = await requirePermission('packing:delete');
  const supabase = await createClient();
  const { data: daily } = await supabase.from('daily_businesses').select('order_date, box_link_id, merge_groups').eq('id', dailyBusinessId).maybeSingle();
  if (daily) {
    const dateError = editableDateError(daily.order_date, (await loadAppSettings(supabase)).allowPastOrderEdit, { allowTomorrow: true });
    if (dateError) return { error: dateError };
  }
  // 지우기 전에 기록을 읽어 두고(이력에 "무엇을 지웠는지" 남긴다), 지운 뒤에 이력을 쌓는다. 읽기에 실패해도 삭제는 막지 않는다.
  const previous = await snapshotPackingRecord(supabase, dailyBusinessId);
  const { error } = await supabase.from('packing_records').delete().eq('daily_business_id', dailyBusinessId);
  if (error) return { error: error.message };
  if ('error' in previous) console.error(`박스 할당 이력(삭제) 준비 실패: ${previous.error}`);
  else if (previous.snapshot && daily) {
    await recordAssignHistory(supabase, {
      dailyBusinessId,
      orderDate: daily.order_date,
      businessName: previous.snapshot.record.business_name,
      event: 'delete',
      userId: access.userId,
      snapshot: snapshotOfRecord(previous.snapshot.boxes, previous.snapshot.items, daily.merge_groups, previous.snapshot.record.items_verified),
    });
  }
  await supabase.from('daily_businesses').update({ total_boxes: 1 }).eq('id', dailyBusinessId);
  // 박스 기록을 지우면 박스 수를 알 수 없으므로 고객사 간 합포장 연결(0072)도 푼다.
  if (daily?.box_link_id) await supabase.rpc('unlink_box_pair', { p_id: dailyBusinessId });
  revalidatePath('/packing-log');
  revalidatePath('/dashboard');
  return { error: null };
}

// 박스 할당 이력(0080) 한 줄을 쌓고, 3일이 지난 줄을 지운다. 이 테이블은 공용 타입(database.ts)에 없어서 타입 없는 클라이언트로 쓴다(필기 이력과 같은 방식).
// 이력은 참고 기록이라 실패해도 현장 제출·삭제를 막지 않는다 — 서버 로그에만 남기고, 마이그레이션 전(테이블 없음)에는 조용히 건너뛴다.
async function recordAssignHistory(
  supabase: PackingClient,
  entry: { dailyBusinessId: string; orderDate: string; businessName: string; event: HistoryEventKind; userId: string; snapshot: HistorySnapshot },
): Promise<void> {
  const db = supabase as unknown as SupabaseClient;
  const { error } = await db.from('packing_assign_history').insert({
    daily_business_id: entry.dailyBusinessId,
    order_date: entry.orderDate,
    business_name: entry.businessName,
    event: entry.event,
    actor: entry.userId,
    box_count: entry.snapshot.boxes.length,
    snapshot: entry.snapshot,
  });
  if (error) {
    if (missingTable(error.message) === null) console.error(`박스 할당 이력 저장 실패: ${error.message}`);
    return;
  }
  const { error: purgeError } = await db.rpc('purge_packing_assign_history');
  if (purgeError) console.error(`박스 할당 이력 정리 실패: ${purgeError.message}`);
}

export interface PackingHistoryEntry {
  id: string;
  event: HistoryEventKind;
  at: string; // ISO 시각
  by: string; // 제출·삭제한 사람 이름
  snapshot: HistorySnapshot;
}

// 한 업체의 박스 할당 이력(최근 3일, 최신순). 이력 칸을 펼칠 때 불러온다.
export async function getPackingHistory(dailyBusinessId: string): Promise<{ entries: PackingHistoryEntry[]; migration: string | null; error: string | null }> {
  await requirePermission('packing:view');
  const supabase = await createClient();
  const db = supabase as unknown as SupabaseClient;
  const since = new Date(Date.now() - HISTORY_KEEP_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const { data, error } = await db
    .from('packing_assign_history')
    .select('id, event, created_at, actor, snapshot')
    .eq('daily_business_id', dailyBusinessId)
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(50);
  if (error) {
    if (missingTable(error.message) !== null) return { entries: [], migration: '0080_packing_assign_history.sql', error: null };
    return { entries: [], migration: null, error: `이력을 읽지 못했습니다: ${error.message}` };
  }
  const rows = (data ?? []) as { id: string; event: string; created_at: string; actor: string | null; snapshot: unknown }[];
  const actorIds = [...new Set(rows.flatMap((r) => (r.actor ? [r.actor] : [])))];
  const { data: profiles } = actorIds.length ? await supabase.from('profiles').select('id, display_name').in('id', actorIds) : { data: [] };
  const nameOf = new Map((profiles ?? []).map((p) => [p.id, p.display_name]));
  const entries: PackingHistoryEntry[] = rows.flatMap((r) => {
    const snapshot = parseSnapshot(r.snapshot);
    if (!snapshot || (r.event !== 'submit' && r.event !== 'delete')) return [];
    return [{ id: r.id, event: r.event, at: r.created_at, by: (r.actor && nameOf.get(r.actor)) || '알 수 없음', snapshot }];
  });
  return { entries, migration: null, error: null };
}

// 주문 목록의 박스 열을 눌렀을 때 뜨는 박스 할당 팝업이 한 업체의 편집 데이터를 읽는다(박스 할당 화면과 같은 로더).
export async function getPackingEditorData(
  dailyBusinessId: string,
): Promise<{ error: string } | { error: null; row: PackingBusiness; boxes: PackingBoxType[]; orderDate: string; today: string; allowPast: boolean }> {
  await requirePermission('packing:view');
  const supabase = await createClient();
  const { data: daily } = await supabase.from('daily_businesses').select('order_date').eq('id', dailyBusinessId).maybeSingle();
  if (!daily) return { error: '주문을 찾지 못했습니다.' };
  const { rows, boxes, settings } = await loadPackingRows(supabase, daily.order_date, dailyBusinessId);
  const row = rows[0];
  if (!row) return { error: '주문을 찾지 못했습니다.' };
  return { error: null, row, boxes, orderDate: daily.order_date, today: todayKST(), allowPast: settings.allowPastOrderEdit };
}
