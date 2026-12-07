'use server';

import { revalidatePath } from 'next/cache';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/server';
import { requirePermission } from '@/lib/permissions/access';
import { todayKST } from '@/lib/order-date';
import { missingTable } from '@/lib/supabase/missing-table';

const MAX_ENTRIES = 50;
const MAX_QUANTITY = 100_000;
const MAX_BUNDLES = 1_000;

export interface StockCountInput {
  entries: { boxId: string; quantity: number }[];
  // 센 시점에 그날 박스 할당 제출분이 이미 재고에서 빠져 있었는지(마감 후에 셌으면 true, 아침에 셌으면 false). 사람이 직접 고른 값이다.
  todayDeducted: boolean;
}

// 전수조사·재조사를 저장한다. 종류마다 한 줄씩 쌓고(추가만 가능), 같은 종류를 다시 입력하면 가장 나중 값이 현재 기준이 된다.
// 화면을 거치지 않고 호출해도 이상한 값이 들어가지 않도록 서버에서 한 번 더 검사한다.
export async function saveStockCounts(input: StockCountInput): Promise<{ error: string | null }> {
  const access = await requirePermission('stock:edit');
  if (!Array.isArray(input.entries) || input.entries.length === 0) return { error: '센 수량을 하나 이상 입력해 주세요.' };
  if (input.entries.length > MAX_ENTRIES) return { error: `한 번에 ${MAX_ENTRIES}종류까지 저장할 수 있습니다.` };
  if (typeof input.todayDeducted !== 'boolean') return { error: '오늘 박스 할당 제출분이 이미 빠진 상태로 셌는지 골라 주세요.' };
  const ids = input.entries.map((e) => e.boxId);
  if (new Set(ids).size !== ids.length) return { error: '같은 박스 종류가 두 번 들어 있습니다.' };
  for (const e of input.entries) {
    if (typeof e.boxId !== 'string' || !Number.isInteger(e.quantity) || e.quantity < 0 || e.quantity > MAX_QUANTITY) return { error: `수량은 0~${MAX_QUANTITY} 사이의 정수여야 합니다.` };
  }

  const supabase = await createClient();
  const { data: boxes, error: boxError } = await supabase.from('boxes').select('id, name').in('id', ids);
  if (boxError) return { error: `박스 종류를 읽지 못했습니다: ${boxError.message}` };
  const nameOf = new Map((boxes ?? []).map((b) => [b.id, b.name]));
  if (nameOf.size !== ids.length) return { error: '삭제된 박스 종류가 있습니다. 화면을 새로고침해 주세요.' };

  // 여러 줄을 한 번에 넣을 때는 모든 줄이 같은 열을 가진다(일부 줄에만 열을 넣으면 나머지가 null로 들어가 제약에 걸린다).
  const today = todayKST();
  const { error } = await (supabase as unknown as SupabaseClient).from('box_stock_events').insert(
    input.entries.map((e) => ({
      kind: 'count',
      box_id: e.boxId,
      box_name: nameOf.get(e.boxId) as string,
      event_date: today,
      quantity: e.quantity,
      today_deducted: input.todayDeducted,
      bundles: null,
      bundle_size: null,
      target_id: null,
      created_by: access.userId,
    })),
  );
  if (error) {
    if (missingTable(error.message) !== null) return { error: '박스 재고 테이블이 아직 없습니다. 마이그레이션 0081_box_stock.sql을 먼저 적용해 주세요.' };
    return { error: `저장하지 못했습니다: ${error.message}` };
  }
  revalidatePath('/stock');
  return { error: null };
}

export interface StockTradeInput {
  entries: { boxId: string; bundles: number }[];
}

// 발주 완료(order)·입고(receipt)를 저장한다. 묶음 수를 장수로 바꿔(묶음 수 × 그 시점의 묶음당 장수) 함께 남긴다. 묶음당 장수가 없는 종류는 받지 않는다.
async function saveTrades(kind: 'order' | 'receipt', input: StockTradeInput): Promise<{ error: string | null; ids: string[] }> {
  const access = await requirePermission('stock:edit');
  if (!Array.isArray(input.entries) || input.entries.length === 0) return { error: '묶음 수를 하나 이상 입력해 주세요.', ids: [] };
  if (input.entries.length > MAX_ENTRIES) return { error: `한 번에 ${MAX_ENTRIES}종류까지 저장할 수 있습니다.`, ids: [] };
  const ids = input.entries.map((e) => e.boxId);
  if (new Set(ids).size !== ids.length) return { error: '같은 박스 종류가 두 번 들어 있습니다.', ids: [] };
  for (const e of input.entries) {
    if (typeof e.boxId !== 'string' || !Number.isInteger(e.bundles) || e.bundles < 1 || e.bundles > MAX_BUNDLES) return { error: `묶음 수는 1~${MAX_BUNDLES} 사이의 정수여야 합니다.`, ids: [] };
  }

  const supabase = await createClient();
  const { data: boxes, error: boxError } = await supabase.from('boxes').select('id, name, bundle_size').in('id', ids);
  if (boxError) return { error: `박스 종류를 읽지 못했습니다: ${boxError.message}`, ids: [] };
  const boxById = new Map((boxes ?? []).map((b) => [b.id, b]));
  if (boxById.size !== ids.length) return { error: '삭제된 박스 종류가 있습니다. 화면을 새로고침해 주세요.', ids: [] };
  const missingSize = ids.map((id) => boxById.get(id)).find((b) => !b?.bundle_size);
  if (missingSize) return { error: `${missingSize.name}: 박스 관리에서 묶음당 장수를 먼저 입력해 주세요.`, ids: [] };

  const today = todayKST();
  const { data: inserted, error } = await (supabase as unknown as SupabaseClient).from('box_stock_events').insert(
    input.entries.map((e) => {
      const box = boxById.get(e.boxId)!;
      const size = box.bundle_size as number;
      return {
        kind,
        box_id: box.id,
        box_name: box.name,
        event_date: today,
        quantity: e.bundles * size,
        today_deducted: null,
        bundles: e.bundles,
        bundle_size: size,
        target_id: null,
        created_by: access.userId,
      };
    }),
  ).select('id');
  if (error) {
    if (missingTable(error.message) !== null) return { error: '박스 재고 테이블이 아직 없습니다. 마이그레이션 0081_box_stock.sql을 먼저 적용해 주세요.', ids: [] };
    return { error: `저장하지 못했습니다: ${error.message}`, ids: [] };
  }
  revalidatePath('/stock');
  return { error: null, ids: ((inserted ?? []) as { id: string }[]).map((r) => r.id) };
}

export const saveStockOrders = async (input: StockTradeInput) => saveTrades('order', input);
export const saveStockReceipts = async (input: StockTradeInput) => saveTrades('receipt', input);

// 잘못 넣은 전수조사·발주·입고를 취소한다. 지우지 않고 "무효" 사건을 쌓아서(이력 유지) 계산에서만 뺀다. 취소한 전수조사는 이전 기준이 다시 현재가 된다.
export async function voidStockEvent(id: string): Promise<{ error: string | null }> {
  const access = await requirePermission('stock:edit');
  if (typeof id !== 'string' || id.length === 0) return { error: '취소할 기록을 찾지 못했습니다.' };
  const db = (await createClient()) as unknown as SupabaseClient;
  const { data: target, error: readError } = await db.from('box_stock_events').select('id, kind, box_id, box_name').eq('id', id).maybeSingle();
  if (readError) return { error: `기록을 읽지 못했습니다: ${readError.message}` };
  if (!target) return { error: '취소할 기록을 찾지 못했습니다.' };
  if (target.kind !== 'count' && target.kind !== 'order' && target.kind !== 'receipt') return { error: '이 기록은 취소할 수 없습니다.' };
  const { data: already } = await db.from('box_stock_events').select('id').eq('kind', 'void').eq('target_id', id).limit(1);
  if (already && already.length > 0) return { error: '이미 취소된 기록입니다.' };

  const { error } = await db.from('box_stock_events').insert({
    kind: 'void',
    box_id: target.box_id,
    box_name: target.box_name,
    event_date: todayKST(),
    quantity: null,
    today_deducted: null,
    bundles: null,
    bundle_size: null,
    target_id: id,
    created_by: access.userId,
  });
  if (error) return { error: `취소하지 못했습니다: ${error.message}` };
  revalidatePath('/stock');
  return { error: null };
}
