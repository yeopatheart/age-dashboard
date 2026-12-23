import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/types/database';
import { fetchAll, mapChunks } from '@/lib/supabase/fetch-all';
import { businessIdsInBothRounds, isUndecidedQuantity, nameWithRound } from '@/lib/orders';
import { orderSignature, parseStoredPlans, type LiveOrderItem } from '@/lib/packing/server';
import { parseSizeSpec, type SizeSpec } from '@/lib/size-spec';
import { loadAppSettings } from '@/lib/settings-server';
import { boxOrdinalsByItem, mulbongBoxesLast, type BoxContent } from './boxes';
import { weighUnitOf, type SizeRange, type WeighDay, type WeighLine } from './lines';

type Client = SupabaseClient<Database>;

function sizeRangeOf(spec: SizeSpec | null): SizeRange | null {
  if (!spec || (spec.minG == null && spec.maxG == null)) return null; // 큰거·작은거처럼 g 범위가 없으면 제한 없음으로 본다
  return { minG: spec.minG, maxG: spec.maxG };
}

// 계량대 패드가 그날 저울에 올릴 주문 줄(미·kg 단위, 취소·미출고 제외)을 읽는다. 읽기만 한다.
// 박스 할당 화면의 loadPackingRows는 읽으면서 추천을 만들어 저장하므로 쓰지 않는다.
// 박스 번호: 제출한 박스 할당이 있으면 그것을, 없으면 지금 주문과 지문이 같은 추천(1순위)을 따른다. 둘 다 없으면 모른다(빈 배열).
export async function loadWeighLines(supabase: Client, orderDate: string): Promise<WeighDay> {
  const { data: dailies, error: dailyError } = await supabase
    .from('daily_businesses')
    .select('id, business_id, round, display_name')
    .eq('order_date', orderDate)
    .order('sort_order')
    .order('id');
  if (dailyError) throw new Error(`계량 고객 조회 실패: ${dailyError.message}`);
  const dailyRows = dailies ?? [];
  if (dailyRows.length === 0) return { lines: [], undecided: {}, others: [], dailyIds: [], itemIds: [] };
  const dailyIds = dailyRows.map((d) => d.id);
  const businessIds = [...new Set(dailyRows.map((d) => d.business_id))];

  const [businesses, items, records, { data: boxTypes, error: boxTypeError }] = await Promise.all([
    mapChunks(businessIds, 100, async (chunk) => {
      const { data, error } = await supabase.from('businesses').select('id, name').in('id', chunk);
      if (error) throw new Error(`업체 조회 실패: ${error.message}`);
      return data ?? [];
    }),
    mapChunks(dailyIds, 100, (chunk) =>
      fetchAll(
        (from, to) =>
          supabase
            .from('order_items')
            .select('id, daily_business_id, product_sequence, product_name_raw, quantity, unit, unshipped_quantity, change_status, size_request, size_spec')
            .in('daily_business_id', chunk)
            .order('product_sequence')
            .order('id')
            .range(from, to),
        '주문 줄 조회 실패: ',
      ),
    ),
    mapChunks(dailyIds, 100, async (chunk) => {
      const { data, error } = await supabase.from('packing_records').select('id, daily_business_id').in('daily_business_id', chunk);
      if (error) throw new Error(`박스 기록 조회 실패: ${error.message}`);
      return data ?? [];
    }),
    supabase.from('boxes').select('id, is_mulbong_box'),
  ]);
  if (boxTypeError) throw new Error(`박스 종류 조회 실패: ${boxTypeError.message}`);

  // 취소·미출고를 뺀 살아 있는 줄(박스 할당 화면과 같은 기준).
  const liveByDaily = new Map<string, { row: (typeof items)[number]; quantity: number }[]>();
  const undecidedCustomers = new Map<string, Set<string>>();
  for (const row of items) {
    if (row.change_status === 'cancelled') continue;
    if (isUndecidedQuantity({ quantity: Number(row.quantity), unit: row.unit })) {
      const name = row.product_name_raw.trim();
      undecidedCustomers.set(name, (undecidedCustomers.get(name) ?? new Set<string>()).add(row.daily_business_id));
      continue;
    }
    const quantity = Number(row.quantity) - Number(row.unshipped_quantity ?? 0);
    if (quantity <= 0) continue;
    const list = liveByDaily.get(row.daily_business_id);
    if (list) list.push({ row, quantity });
    else liveByDaily.set(row.daily_business_id, [{ row, quantity }]);
  }

  // ① 제출한 박스 할당: 박스 순서(position)가 곧 박스 번호다.
  const recordByDaily = new Map(records.map((r) => [r.daily_business_id, r.id]));
  const recordIds = records.map((r) => r.id);
  const packedBoxes = await mapChunks(recordIds, 100, async (chunk) => {
    const { data, error } = await supabase.from('packing_boxes').select('id, record_id, position').in('record_id', chunk).order('position').order('id');
    if (error) throw new Error(`제출한 박스 조회 실패: ${error.message}`);
    return data ?? [];
  });
  const packedItems = await mapChunks(
    packedBoxes.map((b) => b.id),
    100,
    (chunk) =>
      fetchAll((from, to) => supabase.from('packing_box_items').select('id, packing_box_id, order_item_id').in('packing_box_id', chunk).order('id').range(from, to), '제출한 박스 상품 조회 실패: '),
  );
  const itemIdsByBox = new Map<string, string[]>();
  for (const it of packedItems) {
    if (!it.order_item_id) continue;
    const list = itemIdsByBox.get(it.packing_box_id);
    if (list) list.push(it.order_item_id);
    else itemIdsByBox.set(it.packing_box_id, [it.order_item_id]);
  }
  const contentsByDaily = new Map<string, BoxContent[]>();
  const dailyOfRecord = new Map(records.map((r) => [r.id, r.daily_business_id]));
  for (const box of packedBoxes) {
    const dailyId = dailyOfRecord.get(box.record_id);
    if (!dailyId) continue;
    const list = contentsByDaily.get(dailyId) ?? [];
    list.push({ itemIds: itemIdsByBox.get(box.id) ?? [] });
    contentsByDaily.set(dailyId, list);
  }

  // ② 제출 전: 지금 주문과 지문이 같은 추천의 1순위. 주문이 바뀐 뒤의 옛 추천은 맞지 않으니 쓰지 않는다.
  const unsubmitted = dailyIds.filter((id) => !recordByDaily.has(id));
  const recommendations = await mapChunks(unsubmitted, 50, async (chunk) => {
    const { data, error } = await supabase
      .from('packing_recommendations')
      .select('daily_business_id, order_signature, candidates, created_at')
      .in('daily_business_id', chunk)
      .order('created_at');
    if (error) throw new Error(`박스 추천 조회 실패: ${error.message}`);
    return data ?? [];
  });
  const mulbongBox = new Map((boxTypes ?? []).map((b) => [b.id, b.is_mulbong_box]));
  for (const dailyId of unsubmitted) {
    const live: LiveOrderItem[] = (liveByDaily.get(dailyId) ?? []).map(({ row, quantity }) => ({
      id: row.id,
      name: row.product_name_raw,
      unit: row.unit,
      quantity,
      mulbongFlag: false, // 지문에 들어가지 않는다
    }));
    if (live.length === 0) continue;
    const signature = orderSignature(live);
    const match = recommendations.filter((r) => r.daily_business_id === dailyId && r.order_signature === signature).at(-1);
    const plan = match ? parseStoredPlans(match.candidates)[0] : undefined;
    if (!plan) continue;
    const ordered = mulbongBoxesLast(plan.boxes, (b) => mulbongBox.get(b.boxId) ?? b.isMulbongBox);
    contentsByDaily.set(dailyId, ordered.map((b) => ({ itemIds: b.items.map((i) => i.orderItemId) })));
  }

  // 크기 요구: 저장된 해석값이 없는 옛 줄만 원문에서 다시 읽는다.
  const needsParse = items.some((i) => i.size_spec == null && i.size_request);
  const settings = needsParse ? await loadAppSettings(supabase) : null;
  const split = businessIdsInBothRounds(dailyRows.map((d) => ({ businessId: d.business_id, round: d.round })));
  const nameOfBusiness = new Map(businesses.map((b) => [b.id, b.name]));

  const lines: WeighLine[] = [];
  const others = new Map<string, WeighDay['others'][number]>();
  for (const daily of dailyRows) {
    const ordinals = boxOrdinalsByItem(contentsByDaily.get(daily.id) ?? []);
    const customer = nameWithRound(daily.display_name ?? nameOfBusiness.get(daily.business_id) ?? '', daily.round, split.has(daily.business_id));
    for (const { row, quantity } of liveByDaily.get(daily.id) ?? []) {
      const unit = weighUnitOf(row.unit);
      if (!unit) {
        const product = row.product_name_raw.trim();
        const key = `${product}|${row.unit}`;
        others.set(key, { product, unit: row.unit, quantity: (others.get(key)?.quantity ?? 0) + quantity });
        continue;
      }
      const spec = row.size_spec ?? (settings && row.size_request ? parseSizeSpec(row.size_request, settings) : null);
      lines.push({
        itemId: row.id,
        dailyId: daily.id,
        customer,
        product: row.product_name_raw,
        unit,
        quantity,
        boxes: ordinals.get(row.id) ?? [],
        size: sizeRangeOf(spec),
      });
    }
  }
  return {
    lines,
    undecided: Object.fromEntries([...undecidedCustomers].map(([name, customers]) => [name, customers.size])),
    others: [...others.values()].sort((a, b) => a.product.localeCompare(b.product, 'ko')),
    dailyIds,
    itemIds: items.map((i) => i.id),
  };
}
