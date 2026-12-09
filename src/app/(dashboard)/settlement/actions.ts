'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { requirePermission } from '@/lib/permissions/access';
import { parseShippingMethod, shippingInputError, UUID_PATTERN, type ShippingInput } from '@/lib/settlement/shipping';
import { upsertSalesChanges, upsertShippingRows } from '@/lib/settlement/write';
import { salesFieldsError, type SalesLineFields } from '@/lib/settlement/sales-edit';
import { purchaseEntryError, type PurchaseEntryInput } from '@/lib/settlement/purchases';

export interface SalesLineChange {
  itemId: string; // 판매내역 줄(주문 줄 id)
  fields: SalesLineFields; // 보낸 항목만 바꾼다
}

const MAX_ROWS = 5000;
const CHUNK = 500;

// 정산표의 판매 줄 저장. 줄마다 값이 달라도 한 번에 보낸다(칸 하나 수정, 여러 칸 붙여넣기, 아래로 채우기가 모두 이 액션을 쓴다).
// 줄이 처음 입력되면 행을 만들고, 이미 있으면 보낸 항목만 바꾼다(보내지 않은 항목은 그대로).
export async function saveSalesLines(changes: SalesLineChange[]): Promise<{ error: string | null }> {
  await requirePermission('settlement:edit');
  if (changes.length === 0) return { error: null };
  if (changes.length > MAX_ROWS) return { error: `한 번에 ${MAX_ROWS.toLocaleString('ko-KR')}건까지만 바꿀 수 있습니다.` };
  const merged = new Map<string, SalesLineFields>(); // 같은 줄이 겹치면 뒤의 값이 이긴다
  for (const c of changes) {
    if (!UUID_PATTERN.test(c.itemId)) return { error: '판매 줄이 올바르지 않습니다.' };
    const problem = salesFieldsError(c.fields);
    if (problem) return { error: problem };
    const f: SalesLineFields = { ...c.fields };
    if (typeof f.product === 'string') f.product = f.product.trim();
    if (typeof f.unit === 'string') f.unit = f.unit.trim();
    if (f.memo !== undefined) f.memo = f.memo.trim();
    merged.set(c.itemId, { ...merged.get(c.itemId), ...f });
  }
  const supabase = await createClient();
  const result = await upsertSalesChanges(supabase, [...merged].map(([itemId, fields]) => ({ itemId, label: '', fields, diffs: [] })));
  if (result.error) return result;
  revalidatePath('/settlement');
  return { error: null };
}

// 고객 카드 단위 값(사업자구분·입금) 저장(0064). 여러 카드에 같은 값을 한꺼번에 적용할 수 있다. 보낸 항목만 바꾼다.
export async function saveCardSettings(cardIds: string[], patch: { sellerId?: string | null; paid?: boolean }): Promise<{ error: string | null }> {
  await requirePermission('settlement:edit');
  const ids = [...new Set(cardIds)];
  if (ids.length === 0) return { error: null };
  if (ids.length > MAX_ROWS || ids.some((id) => !UUID_PATTERN.test(id))) return { error: '고객 카드가 올바르지 않습니다.' };
  const fields: { seller_id?: string | null; paid?: boolean } = {};
  if (patch.sellerId !== undefined) {
    if (patch.sellerId !== null && !UUID_PATTERN.test(patch.sellerId)) return { error: '사업자 구분이 올바르지 않습니다.' };
    fields.seller_id = patch.sellerId;
  }
  if (patch.paid !== undefined) fields.paid = patch.paid === true;
  if (Object.keys(fields).length === 0) return { error: null };
  const supabase = await createClient();
  for (let i = 0; i < ids.length; i += CHUNK) {
    const rows = ids.slice(i, i + CHUNK).map((daily_business_id) => ({ daily_business_id, ...fields }));
    const { error } = await supabase.from('settlement_cards').upsert(rows, { onConflict: 'daily_business_id' });
    if (error) {
      if (error.code === '23503') return { error: '주문 카드나 사업자가 바뀌어 저장하지 못했습니다. 화면을 새로고침한 뒤 다시 시도해주세요.' };
      return { error: error.message };
    }
  }
  revalidatePath('/settlement');
  revalidatePath('/dispatch'); // 보내기 화면도 사업자구분으로 영수증 대상을 묶는다
  return { error: null };
}

// ─── 매입 장부 · 매입처 지급 ───────────────────────────────

const isRealDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;

// 매입 장부 줄 저장. id가 없으면 새 줄을 만들고, 있으면 그 줄을 보낸 값 전체로 바꾼다. 저장한 줄의 id를 돌려준다.
export async function savePurchaseEntry(date: string, input: PurchaseEntryInput): Promise<{ error: string | null; id: string | null }> {
  await requirePermission('settlement:edit');
  if (!isRealDate(date)) return { error: '날짜가 올바르지 않습니다.', id: null };
  if (input.id !== null && !UUID_PATTERN.test(input.id)) return { error: '매입 줄이 올바르지 않습니다.', id: null };
  if (input.supplierId !== null && !UUID_PATTERN.test(input.supplierId)) return { error: '매입처가 올바르지 않습니다.', id: null };
  const problem = purchaseEntryError(input);
  if (problem) return { error: problem, id: null };
  const memo = input.memo.trim();
  const row = { order_date: date, product_name: input.product.trim(), supplier_id: input.supplierId, quantity: input.quantity, unit_price: input.unitPrice, amount: input.amount, memo: memo === '' ? null : memo };
  const supabase = await createClient();
  const fk = '매입처가 삭제되어 저장하지 못했습니다. 화면을 새로고침한 뒤 다시 시도해주세요.';
  if (input.id === null) {
    const { data, error } = await supabase.from('settlement_purchase_entries').insert(row).select('id').single();
    if (error) return { error: error.code === '23503' ? fk : error.message, id: null };
    revalidatePath('/settlement');
    return { error: null, id: data.id };
  }
  // 날짜는 바꾸지 않는다(그 줄이 속한 날짜의 장부다).
  const { order_date: _date, ...changes } = row;
  void _date;
  const { data, error } = await supabase.from('settlement_purchase_entries').update(changes).eq('id', input.id).eq('order_date', date).select('id');
  if (error) return { error: error.code === '23503' ? fk : error.message, id: null };
  if (!data || data.length === 0) return { error: '이 줄이 이미 지워졌습니다. 화면을 새로고침한 뒤 다시 시도해주세요.', id: null };
  revalidatePath('/settlement');
  return { error: null, id: input.id };
}

export async function deletePurchaseEntry(date: string, id: string): Promise<{ error: string | null }> {
  await requirePermission('settlement:edit');
  if (!isRealDate(date) || !UUID_PATTERN.test(id)) return { error: '매입 줄이 올바르지 않습니다.' };
  const supabase = await createClient();
  const { error } = await supabase.from('settlement_purchase_entries').delete().eq('id', id).eq('order_date', date);
  if (error) return { error: error.message };
  revalidatePath('/settlement');
  return { error: null };
}

// 매입처별 지급 체크(그날 그 매입처에 지급했는지). 여러 매입처를 한꺼번에 바꿀 수 있다.
export async function saveSupplierPaid(date: string, supplierIds: string[], paid: boolean): Promise<{ error: string | null }> {
  await requirePermission('settlement:edit');
  if (!isRealDate(date)) return { error: '날짜가 올바르지 않습니다.' };
  const ids = [...new Set(supplierIds)];
  if (ids.length === 0) return { error: null };
  if (ids.length > MAX_ROWS || ids.some((id) => !UUID_PATTERN.test(id))) return { error: '매입처가 올바르지 않습니다.' };
  const supabase = await createClient();
  for (let i = 0; i < ids.length; i += CHUNK) {
    const rows = ids.slice(i, i + CHUNK).map((supplier_id) => ({ order_date: date, supplier_id, paid: paid === true }));
    const { error } = await supabase.from('settlement_supplier_payments').upsert(rows, { onConflict: 'order_date,supplier_id' });
    if (error) return { error: error.code === '23503' ? '매입처가 삭제되어 저장하지 못했습니다. 화면을 새로고침한 뒤 다시 시도해주세요.' : error.message };
  }
  revalidatePath('/settlement');
  return { error: null };
}

// ─── 배송비(버스·퀵·택배) ────────────────────────────────────────────────────

// 배송비 저장. 행은 (카드 × 수단)이고 처음 저장하면 만들고 이미 있으면 보낸 값으로 바꾼다. 제안 줄도 이 액션으로 저장한다.
export async function saveShippingRows(rows: ShippingInput[]): Promise<{ error: string | null }> {
  await requirePermission('settlement:edit');
  if (rows.length === 0) return { error: null };
  if (rows.length > MAX_ROWS) return { error: `한 번에 ${MAX_ROWS.toLocaleString('ko-KR')}건까지만 바꿀 수 있습니다.` };
  for (const r of rows) {
    const problem = shippingInputError(r);
    if (problem) return { error: problem };
  }
  const supabase = await createClient();
  const result = await upsertShippingRows(supabase, rows);
  if (result.error) return result;
  revalidatePath('/settlement');
  return { error: null };
}

// 저장한 배송비 한 줄을 지운다(설정으로 만든 제안 줄은 다시 나타난다). 잘못 추가한 줄을 정리할 때 쓴다.
export async function deleteShippingRow(cardId: string, method: string): Promise<{ error: string | null }> {
  await requirePermission('settlement:edit');
  if (!UUID_PATTERN.test(cardId) || !parseShippingMethod(method)) return { error: '배송비 행이 올바르지 않습니다.' };
  const supabase = await createClient();
  const { error } = await supabase.from('settlement_shipping').delete().eq('daily_business_id', cardId).eq('method', parseShippingMethod(method)!);
  if (error) return { error: error.message };
  revalidatePath('/settlement');
  return { error: null };
}
