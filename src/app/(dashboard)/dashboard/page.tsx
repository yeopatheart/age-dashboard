import { createClient } from '@/lib/supabase/server';
import { loadAppSettings } from '@/lib/settings-server';
import type { OrderItem, OrderRow } from '@/lib/orders';
import { findChangedAfterPackingIgnoringRenames } from '@/lib/packing/server';
import { normalizeMergeGroups } from '@/lib/box-merge';
import { boxStatesOf, type LabelRow } from '@/lib/overview';
import { sizeRangeOf } from '@/lib/weighing/lines';
import { BoardWeightsProvider } from './board-weights';
import { DashboardClient } from './dashboard-client';
import { requireMenu } from '@/lib/permissions/access';
import { fetchAll, selectAll } from '@/lib/supabase/fetch-all';
import { missingTable } from '@/lib/supabase/missing-table';
import { headers } from 'next/headers';
import { todayKST } from '@/lib/order-date';
import { stickerScopeOf, type BusinessSticker, type ItemSticker, type StickerPresetOption } from '@/lib/stickers';

const ORDER_ITEM_COLUMNS = 'id, daily_business_id, product_sequence, product_id, product_name_raw, quantity, unit, secondary_weight_kg, measured_weight_kg, size_request, size_spec, is_mulbong, has_aerator, is_packed, unshipped_quantity, unshipped_reason, change_status';

// 주문 줄을 읽는다. 처음 입력 수량 열(0060)이 아직 없으면 그 열 없이 다시 읽는다 — 마이그레이션 적용 전에 배포해도 주문 목록이 열리고, 변경분만 보이지 않는다.
async function loadOrderItemRows(supabase: Awaited<ReturnType<typeof createClient>>, dailyBusinessIds: string[]) {
  try {
    return await selectAll((from, to) => supabase.from('order_items').select(`${ORDER_ITEM_COLUMNS}, base_quantity, base_unit`).in('daily_business_id', dailyBusinessIds).order('id').range(from, to), '주문 줄 조회 실패: ');
  } catch (e) {
    if (missingTable(e) !== 'order_item_base') throw e;
    return selectAll((from, to) => supabase.from('order_items').select(ORDER_ITEM_COLUMNS).in('daily_business_id', dailyBusinessIds).order('id').range(from, to), '주문 줄 조회 실패: ');
  }
}

// 조인을 얕은 여러 쿼리로 나눠서 처리한다 — database.ts가 아직 손으로 쓴 임시 타입이라
// Supabase의 중첩 select(embedding) 타입 추론에 기대지 않고, 각 테이블을 그대로 select해서
// 여기서 직접 맵으로 합친다. 실제 프로젝트 연결 후 생성 타입으로 교체하면 임베딩으로 단순화 가능.
//
// 행(row)은 order_item이 아니라 daily_business 기준으로 만든다 — "새 주문 추가"로 방금 만든,
// 아직 상품이 하나도 없는 업체도 매트릭스에 빈 줄로 보여야 하기 때문이다.
export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  // 휴대폰이면 처음부터 모바일 화면을 그린다(서버는 화면 폭을 모르므로 기기 종류로 판단하고, 브라우저가 폭으로 다시 확정한다).
  const initialMobile = /Mobile|Android|iPhone|iPod/i.test((await headers()).get('user-agent') ?? '');
  const accessCheck = requireMenu('dashboard'); // 권한 확인도 다른 조회와 같이 보낸다(보호는 마지막에 await로 확정)
  const supabase = await createClient();
  const today = todayKST();
  // ?date=YYYY-MM-DD로 과거 날짜를 조회한다. 형식이 틀리거나 미래면 오늘로 본다.
  const { date } = await searchParams;
  const orderDate = date && /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= today ? date : today;

  // 1단계: 서로 의존하지 않는 조회는 한 번에 보낸다 — 순서대로 await하면 DB 왕복 시간이 그대로 더해진다.
  // 업체(고객사) 전체 목록은 여기서 읽지 않는다: 화면은 이 날짜 카드의 업체 이름만 필요하므로 2단계에서 그 업체만 읽고,
  // "새 주문 추가"의 검색 목록은 그 창을 열 때 따로 받는다(loadBusinessDirectory). 이 페이지는 실시간 변경·안전 새로고침마다
  // 켜진 기기 수만큼 다시 읽히는데, 날짜와 무관한 전체 목록을 매번 싣는 것이 부하였다(2026-11-14). 상품은 1000개를 넘을 수 있어 페이지로 나눠 모두 읽는다.
  const [, { data: allTerminals, error: terminalError }, { data: dailyBusinesses, error: dailyError }, productRows, settings, { data: highlightRows, error: highlightError }, { data: presetRows, error: presetError }, { data: highlightMemoryRows, error: highlightMemoryError }] =
    await Promise.all([
      accessCheck,
      supabase.from('terminals').select('id, name, fill_color, border_color, is_separate, is_parcel').order('name'),
      supabase
        .from('daily_businesses')
        .select('id, business_id, business_number, round, memo, terminal_id, display_name, merge_groups, box_link_id')
        .eq('order_date', orderDate)
        .order('sort_order')
        .order('business_number'), // 같은 순서 값이면 발급 번호순(화면 번호가 매번 같게)
      fetchAll((from, to) => supabase.from('products').select('name, fill_color, border_color').order('id').range(from, to), '상품 조회 실패: '),
      loadAppSettings(supabase),
      supabase.from('daily_product_highlights').select('product_name, position').eq('order_date', orderDate).order('position'),
      // 칠판에서 붙일 수 있는 스티커 목록(0074). 스티커 도구를 쓸 때만 필요하지만 한 줄이라 같은 단계에서 함께 읽는다.
      supabase.from('sticker_presets').select('id, label, fill_color, border_color, uses_quantity, scope').order('sort_order').order('created_at'),
      // 상품별로 지난번에 쓴 강조 색(0078). 강조한 적 있는 상품만 있어 줄 수가 적다.
      supabase.from('product_highlight_colors').select('product_name, slot'),
    ]);
  // 강조 상품은 이름 색만 바꾸는 보조 표시다. 일시적으로 못 읽었다고 주문 목록 전체를 오류 화면으로 바꾸지 않고 강조만 빼고 보여 준다(다음 갱신에 돌아온다).
  // 마이그레이션 0023이 없어서 생기는 오류는 서버 로그에 남겨 알아볼 수 있게 한다.
  // 스티커 목록도 보조 정보다: 못 읽으면 스티커 도구의 목록만 비고 주문 목록은 그대로 열린다.
  if (presetError) console.error(`스티커 목록 조회 실패(마이그레이션 0074 미적용이거나 일시 오류): ${presetError.message}`);
  const stickerPresets: StickerPresetOption[] = (presetRows ?? []).map((p) => ({ id: p.id, label: p.label, fillColor: p.fill_color, borderColor: p.border_color, usesQuantity: p.uses_quantity, scope: stickerScopeOf(p.scope) }));
  if (highlightError) console.error(`강조 상품 조회 실패(마이그레이션 0023 미적용이거나 일시 오류): ${highlightError.message}`);
  if (highlightMemoryError) console.error(`강조 색 기억 조회 실패(마이그레이션 0078 미적용이거나 일시 오류): ${highlightMemoryError.message}`);

  // 조회 오류(예: 아직 적용 안 된 마이그레이션의 컬럼)를 빈 화면으로 삼키면 "주문이 사라진 것"처럼 보인다.
  if (dailyError) throw new Error(`대시보드 조회 실패: ${dailyError.message}`);
  if (terminalError) throw new Error(`터미널 조회 실패: ${terminalError.message}`);
  const dailyBusinessRows = dailyBusinesses ?? [];
  const dailyBusinessIds = dailyBusinessRows.map((d) => d.id);
  const businessIds = [...new Set(dailyBusinessRows.map((d) => d.business_id))];

  // 2단계: 오늘 카드 id가 정해지면 주문 줄·박스 제출 기록·추천 기록을 한 번에 읽는다.
  const [{ data: orderItemRows }, { data: packingRecordRows }, { data: recommendationRows }, { data: labelRows }, { data: businessData, error: businessError }, { data: stickerRows, error: stickerError }, { data: businessStickerRows, error: businessStickerError }] = dailyBusinessIds.length
    ? await Promise.all([
        loadOrderItemRows(supabase, dailyBusinessIds),
        supabase.from('packing_records').select('id, daily_business_id, order_signature').in('daily_business_id', dailyBusinessIds),
        supabase.from('packing_recommendations').select('daily_business_id, order_signature, created_at').in('daily_business_id', dailyBusinessIds).order('created_at'),
        selectAll((from, to) => supabase.from('box_labels').select('daily_business_id, seq, loaded_at').in('daily_business_id', dailyBusinessIds).order('id').range(from, to), '라벨 조회 실패: '),
        supabase.from('businesses').select('id, name').in('id', businessIds),
        // 스티커는 업체 카드 id로 주문 줄과 같은 단계에서 읽는다(주문 줄을 읽은 뒤 또 읽는 왕복이 없다).
        supabase.from('order_item_stickers').select('id, order_item_id, label, fill_color, border_color, quantity').in('daily_business_id', dailyBusinessIds).order('created_at').order('id'),
        // 고객사 스티커(0076)도 같은 단계에서 읽는다.
        supabase.from('business_stickers').select('id, daily_business_id, label, fill_color, border_color').in('daily_business_id', dailyBusinessIds).order('created_at').order('id'),
      ])
    : [{ data: [] }, { data: [] }, { data: [] }, { data: [] }, { data: [], error: null }, { data: [], error: null }, { data: [], error: null }];
  if (businessError) throw new Error(`업체 조회 실패: ${businessError.message}`);
  // 스티커는 주문 목록을 돕는 보조 표시다. 아직 마이그레이션(0075)이 적용 전이거나 일시적으로 못 읽었다고 주문 목록 전체를 오류 화면으로 바꾸지 않고 스티커만 빼고 보여 준다
  // (강조 상품과 같은 방식). 다음 갱신에 돌아오며, 원인은 서버 로그에서 알아볼 수 있다.
  if (stickerError) console.error(`스티커 조회 실패(마이그레이션 0075 미적용이거나 일시 오류): ${stickerError.message}`);
  if (businessStickerError) console.error(`고객사 스티커 조회 실패(마이그레이션 0076 미적용이거나 일시 오류): ${businessStickerError.message}`);
  const businessStickers: BusinessSticker[] = (businessStickerRows ?? []).map((s) => ({ id: s.id, dailyBusinessId: s.daily_business_id, label: s.label, fillColor: s.fill_color, borderColor: s.border_color }));
  const stickers: ItemSticker[] = (stickerRows ?? []).map((s) => ({ id: s.id, orderItemId: s.order_item_id, label: s.label, fillColor: s.fill_color, borderColor: s.border_color, quantity: s.quantity }));
  const businessRows = businessData ?? [];

  // 3단계: "박스" 열은 박스 할당에서 제출한 박스 수다 — 대시보드에서 따로 입력하지 않으므로 제출 기록에서 바로 센다.
  const recordIds = (packingRecordRows ?? []).map((r) => r.id);
  const { data: packingBoxRows } = recordIds.length
    ? await selectAll((from, to) => supabase.from('packing_boxes').select('record_id').in('record_id', recordIds).order('id').range(from, to), '박스 조회 실패: ')
    : { data: [] };
  const dailyByRecordId = new Map((packingRecordRows ?? []).map((r) => [r.id, r.daily_business_id]));
  const boxCountByDaily = new Map<string, number>();
  for (const box of packingBoxRows ?? []) {
    const dailyId = dailyByRecordId.get(box.record_id);
    if (dailyId) boxCountByDaily.set(dailyId, (boxCountByDaily.get(dailyId) ?? 0) + 1);
  }

  const labelsByDaily = new Map<string, LabelRow[]>();
  for (const label of labelRows ?? []) {
    const list = labelsByDaily.get(label.daily_business_id) ?? [];
    list.push({ seq: label.seq, loaded: !!label.loaded_at });
    labelsByDaily.set(label.daily_business_id, list);
  }

  const terminalNameById = new Map((allTerminals ?? []).map((t) => [t.id, t.name]));
  const parcelTerminalIds = new Set((allTerminals ?? []).filter((t) => t.is_parcel).map((t) => t.id));
  const businessById = new Map(businessRows.map((b) => [b.id, b]));

  const rows: OrderRow[] = dailyBusinessRows.flatMap((daily) => {
    const business = businessById.get(daily.business_id);
    if (!business) return [];
    const parcel = !!daily.terminal_id && parcelTerminalIds.has(daily.terminal_id);
    const totalBoxes = boxCountByDaily.get(daily.id) ?? (parcel ? 1 : null);
    return [
      {
        dailyBusinessId: daily.id,
        businessId: business.id,
        businessName: daily.display_name ?? business.name,
        defaultName: business.name,
        // 터미널은 그날 카드의 값이다(고객사의 터미널은 기본값일 뿐, 날짜별로 다를 수 있다).
        terminal: daily.terminal_id ? terminalNameById.get(daily.terminal_id) ?? '' : '',
        businessNumber: daily.business_number,
        round: daily.round,
        // 박스 할당에서 제출한 박스 수. 택배 터미널은 아직 할당 전이면 1박스로 보고, 박스 할당에서 박스 수가 정해지면 그 수로 바뀐다.
        totalBoxes,
        memo: daily.memo,
        parcel,
        mergeGroups: normalizeMergeGroups(daily.merge_groups, totalBoxes ?? 99),
        boxLinkId: daily.box_link_id,
        boxStates: parcel ? [] : boxStatesOf(totalBoxes, labelsByDaily.get(daily.id) ?? []),
      },
    ];
  });

  // 박스 구성을 정한 뒤 주문이 바뀐 업체에는 이름 옆에 작은 "박스" 배지를 단다(박스 상세는 박스 기록 화면에서 본다).
  // 주문 줄을 카드별로 한 번만 묶는다(카드마다 전체 줄을 다시 훑지 않는다).
  const liveItemsByDaily = new Map<string, { id: string; name: string; unit: string; quantity: number; mulbongFlag: boolean }[]>();
  for (const r of orderItemRows ?? []) {
    const quantity = Number(r.quantity) - Number(r.unshipped_quantity ?? 0);
    if (r.change_status === 'cancelled' || !(quantity > 0)) continue;
    const list = liveItemsByDaily.get(r.daily_business_id) ?? [];
    list.push({ id: r.id, name: r.product_name_raw, unit: r.unit, quantity, mulbongFlag: r.is_mulbong });
    liveItemsByDaily.set(r.daily_business_id, list);
  }
  // 상품 이름만 고친 업체는 박스를 다시 볼 필요가 없으므로 경고에서 뺀다.
  const changedAfterPacking = await findChangedAfterPackingIgnoringRenames(
    supabase,
    dailyBusinessIds.map((id) => ({ dailyBusinessId: id, items: liveItemsByDaily.get(id) ?? [] })),
    packingRecordRows ?? [],
    recommendationRows ?? [],
  );
  for (const row of rows) row.packingChanged = changedAfterPacking.has(row.dailyBusinessId);

  const rowByDailyBusinessId = new Map(rows.map((r) => [r.dailyBusinessId, r]));

  const items: OrderItem[] = (orderItemRows ?? []).flatMap((row) => {
    const orderRow = rowByDailyBusinessId.get(row.daily_business_id);
    if (!orderRow) return [];

    return [
      {
        id: row.id,
        dailyBusinessId: orderRow.dailyBusinessId,
        businessId: orderRow.businessId,
        businessName: orderRow.businessName,
        terminal: orderRow.terminal,
        businessNumber: orderRow.businessNumber,
        productSequence: row.product_sequence,
        productId: row.product_id,
        productName: row.product_name_raw,
        quantity: Number(row.quantity),
        unit: row.unit,
        secondaryWeightKg: row.secondary_weight_kg ?? undefined,
        measuredWeightKg: row.measured_weight_kg == null ? undefined : Number(row.measured_weight_kg),
        sizeRequest: row.size_request ?? undefined,
        sizeRange: sizeRangeOf(row.size_spec) ?? undefined,
        isMulbong: row.is_mulbong,
        hasAerator: row.has_aerator,
        isPacked: row.is_packed,
        unshippedQuantity: Number(row.unshipped_quantity ?? 0),
        unshippedReason: row.unshipped_reason ?? undefined,
        changeStatus: row.change_status,
        baseQuantity: 'base_quantity' in row && (typeof row.base_quantity === 'number' || typeof row.base_quantity === 'string') ? Number(row.base_quantity) : undefined,
        baseUnit: 'base_unit' in row && typeof row.base_unit === 'string' ? row.base_unit : undefined,
      },
    ];
  });

  return (
    <BoardWeightsProvider orderDate={orderDate}>
      <DashboardClient
        rows={rows}
        items={items}
        allTerminals={allTerminals ?? []}
        orderDate={orderDate}
        unshippedReasons={settings.unshippedReasons}
        allowPast={settings.allowPastOrderEdit}
        highlights={(highlightRows ?? []).map((h) => ({ name: h.product_name, position: h.position }))}
        highlightMemory={Object.fromEntries((highlightMemoryRows ?? []).map((m) => [m.product_name, m.slot]))}
        stickers={stickers}
        businessStickers={businessStickers}
        stickerPresets={stickerPresets}
        initialMobile={initialMobile}
        productColors={Object.fromEntries(productRows.map((p) => [p.name, { fill: p.fill_color, border: p.border_color }]))}
        today={today}
      />
    </BoardWeightsProvider>
  );
}
