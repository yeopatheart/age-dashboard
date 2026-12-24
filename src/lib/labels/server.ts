// 송장 라벨의 DB 접근(서버 전용): 라벨 디자인 읽기, 업체 카드별 박스 라벨 상태 읽기.
import { LABEL_CONFIRM_KEY, normalizeConfirmMode, pendingSeqsOf, PENDING_VISIBLE_MINUTES, type LabelConfirmMode, type PrintJobItem } from './print-job';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/types/database';
import { loadAppSettings } from '@/lib/settings-server';
import { normalizeMergeGroups, type MergeGroups } from '@/lib/box-merge';
import { nameWithRound } from '@/lib/orders';
import { missingTable, rowsOrMissing } from '@/lib/supabase/missing-table';
import { summarizeStalls, type StallRecord } from './batch';
import { DEFAULT_TEMPLATE, buildTemplate, type LabelData, type LabelTemplate } from './template';

type Client = SupabaseClient<Database>;

// 사용 중인 디자인의 id를 저장하는 app_settings 키
export const LABEL_ACTIVE_DESIGN_KEY = 'labelActiveDesign';

export interface LabelDesign {
  id: string;
  name: string;
  template: LabelTemplate;
}

// 저장된 디자인 전부(만든 순서)와 사용 중인 디자인 id. 사용 중 지정이 없거나 지워진 디자인을 가리키면 첫 디자인이 사용 중이다.
// 테이블이 없으면(마이그레이션 0050 전) missing에 테이블 이름을 담아 돌려준다. 그 밖의 오류는 던진다.
export async function loadLabelDesigns(supabase: Client): Promise<{ designs: LabelDesign[]; activeId: string | null; missing: string | null }> {
  const { rows, missing } = await rowsOrMissing(
    (async () => {
      const { data, error } = await supabase.from('label_designs').select('id, name, width_mm, height_mm, elements').order('created_at').order('id');
      if (error) throw new Error(error.message);
      return data ?? [];
    })(),
  );
  if (missing) return { designs: [], activeId: null, missing };
  const designs = rows.map((r) => ({ id: r.id, name: r.name, template: buildTemplate(r) }));
  const { data: setting } = await supabase.from('app_settings').select('value').eq('key', LABEL_ACTIVE_DESIGN_KEY).maybeSingle();
  const saved = typeof setting?.value === 'string' ? setting.value : null;
  const activeId = designs.find((d) => d.id === saved)?.id ?? designs[0]?.id ?? null;
  return { designs, activeId, missing: null };
}

// 출력·미리보기에 쓰는 디자인: 사용 중인 디자인. 저장된 디자인이 없으면 코드의 기본 배치다.
export async function loadLabelTemplate(supabase: Client): Promise<LabelTemplate> {
  const { designs, activeId } = await loadLabelDesigns(supabase);
  return designs.find((d) => d.id === activeId)?.template ?? DEFAULT_TEMPLATE;
}

// 박스 한 개(순번 seq)의 라벨 상태. printCount = 지금까지 출력(재출력 포함)한 횟수.
export interface CardLabelInfo {
  seq: number;
  barcode: string;
  printCount: number;
  lastPrintedAt: string | null;
  loadedAt: string | null;
  // 마지막 출력 때 라벨에 찍힌 박스 종류(null = 안 찍음, undefined = 알 수 없음: 마이그레이션 0051 적용 전)
  printedBoxType?: string | null;
}

export async function loadCardLabels(supabase: Client, dailyBusinessId: string): Promise<CardLabelInfo[]> {
  // printed_box_type 열(0051)이 아직 없으면 그 열 없이 다시 읽는다(없는 열 때문에 모든 라벨이 "미출력"으로 보이면 안 된다).
  const withType = await supabase.from('box_labels').select('id, seq, barcode, loaded_at, printed_box_type').eq('daily_business_id', dailyBusinessId).order('seq');
  let columnMissing = false;
  let labels: { id: string; seq: number; barcode: string; loaded_at: string | null; printed_box_type?: string | null }[] | null = withType.data;
  if (withType.error) {
    if (missingTable(withType.error.message) !== 'label_printed_box_type') throw new Error(`라벨 조회 실패: ${withType.error.message}`);
    columnMissing = true;
    labels = (await supabase.from('box_labels').select('id, seq, barcode, loaded_at').eq('daily_business_id', dailyBusinessId).order('seq')).data;
  }
  const rows = labels ?? [];
  if (rows.length === 0) return [];
  const { data: events } = await supabase
    .from('box_label_events')
    .select('label_id, created_at')
    .eq('event', 'print')
    .in('label_id', rows.map((l) => l.id))
    .order('created_at', { ascending: false });
  const printCount = new Map<string, number>();
  const lastPrinted = new Map<string, string>();
  for (const e of events ?? []) {
    printCount.set(e.label_id, (printCount.get(e.label_id) ?? 0) + 1);
    if (!lastPrinted.has(e.label_id)) lastPrinted.set(e.label_id, e.created_at);
  }
  return rows.map((l) => ({
    seq: l.seq,
    barcode: l.barcode,
    printCount: printCount.get(l.id) ?? 0,
    lastPrintedAt: lastPrinted.get(l.id) ?? null,
    loadedAt: l.loaded_at,
    printedBoxType: columnMissing ? undefined : l.printed_box_type ?? null,
  }));
}

// 박스 할당에서 제출한 박스 종류 이름을 박스 순서대로 읽는다(라벨 N번 = N번째 박스 = 배열의 N-1번째). 제출 전이면 빈 배열.
export async function loadSubmittedBoxTypes(supabase: Client, dailyBusinessId: string): Promise<string[]> {
  const { data: record } = await supabase.from('packing_records').select('id').eq('daily_business_id', dailyBusinessId).maybeSingle();
  if (!record) return [];
  const { data: boxes, error } = await supabase.from('packing_boxes').select('box_name').eq('record_id', record.id).order('position').order('id');
  if (error) throw new Error(`박스 조회 실패: ${error.message}`);
  return (boxes ?? []).map((b) => b.box_name);
}

// 한 업체 카드의 라벨에 공통으로 들어가는 값(박스 번호·바코드만 박스마다 다르다).
export interface CardLabelBase {
  orderDate: string;
  businessNumber: number;
  data: Omit<LabelData, 'boxNo' | 'barcode' | 'merge' | 'boxType'>;
  mergeGroups: MergeGroups; // 합포장 묶음(라벨의 합포장 표시에 쓴다)
}

export async function loadCardLabelBase(supabase: Client, dailyBusinessId: string): Promise<CardLabelBase | null> {
  const { data: daily } = await supabase.from('daily_businesses').select('id, order_date, business_id, business_number, round, terminal_id, display_name, merge_groups').eq('id', dailyBusinessId).maybeSingle();
  if (!daily) return null;
  const [{ data: business }, { data: terminal }, settings, { data: sameDay }] = await Promise.all([
    supabase.from('businesses').select('name').eq('id', daily.business_id).maybeSingle(),
    daily.terminal_id ? supabase.from('terminals').select('name, is_separate').eq('id', daily.terminal_id).maybeSingle() : Promise.resolve({ data: null }),
    loadAppSettings(supabase),
    // 같은 날 같은 업체의 차수(1차·2차 둘 다 있으면 라벨 이름에 차수를 붙인다)
    supabase.from('daily_businesses').select('round').eq('order_date', daily.order_date).eq('business_id', daily.business_id),
  ]);
  const split = new Set((sameDay ?? []).map((r) => r.round)).size > 1;
  return {
    orderDate: daily.order_date,
    businessNumber: daily.business_number,
    mergeGroups: normalizeMergeGroups(daily.merge_groups),
    data: {
      terminal: terminal?.name ?? '',
      separate: terminal?.is_separate ?? false,
      business: nameWithRound(daily.display_name ?? business?.name ?? '', daily.round, split),
      date: daily.order_date,
      company: settings.companyName,
      contact: settings.contactPhone,
    },
  };
}

// 프린터가 찍지 못하는 가장자리 여백(mm). 라벨 설정 화면에서 빗금으로 보여주고, 여백에 걸친 항목에 경고한다.
// 프린터마다 달라서 app_settings에 따로 저장한다(AppSettings에는 넣지 않는다 — 시스템 설정 저장이 이 값을 덮어쓰지 않게).
export const LABEL_MARGIN_KEY = 'labelMarginMm';
export const DEFAULT_LABEL_MARGIN_MM = 2;
export const clampLabelMargin = (v: unknown) => {
  const n = typeof v === 'number' ? v : parseFloat(String(v));
  return Number.isFinite(n) ? Math.min(10, Math.max(0, Math.round(n * 2) / 2)) : DEFAULT_LABEL_MARGIN_MM;
};

// 롤 방향에 맞춰 라벨을 90도 돌려 출력할지. 프린터·롤 방향에 따라 정해지므로 여백처럼 app_settings에 따로 저장한다.
export const LABEL_ROTATE_KEY = 'labelRotate';

export async function loadLabelRotate(supabase: Client): Promise<boolean> {
  const { data } = await supabase.from('app_settings').select('value').eq('key', LABEL_ROTATE_KEY).maybeSingle();
  return data?.value === true;
}

export async function loadLabelMargin(supabase: Client): Promise<number> {
  const { data } = await supabase.from('app_settings').select('value').eq('key', LABEL_MARGIN_KEY).maybeSingle();
  return data ? clampLabelMargin(data.value) : DEFAULT_LABEL_MARGIN_MM;
}

// 라벨 출력 확정 방식(설정). 값이 없으면 'button'(예전 동작).
export async function loadLabelConfirmMode(supabase: Client): Promise<LabelConfirmMode> {
  const { data } = await supabase.from('app_settings').select('value').eq('key', LABEL_CONFIRM_KEY).maybeSingle();
  return normalizeConfirmMode(data?.value);
}

// 한 업체 카드에서 에이전트의 인쇄 완료 확인을 기다리는 박스 순번. 마이그레이션 0061 전이면 테이블이 없으므로 빈 배열(확정 방식이 'button'이면 부를 필요도 없다).
export async function loadPendingLabelSeqs(supabase: Client, dailyBusinessId: string): Promise<number[]> {
  const since = new Date(Date.now() - PENDING_VISIBLE_MINUTES * 60_000).toISOString();
  const { data, error } = await supabase.from('label_print_jobs').select('items, created_at').eq('status', 'pending').gte('created_at', since);
  if (error) {
    if (missingTable(error.message) === 'label_print_jobs') return [];
    throw new Error(`출력 확인 대기 조회 실패: ${error.message}`);
  }
  return pendingSeqsOf((data ?? []).map((j) => ({ items: j.items as PrintJobItem[], createdAt: j.created_at })), dailyBusinessId, new Date());
}

export const STALL_WINDOW_DAYS = 60;

// 최근 일괄 출력 횟수와 멈춤 기록(라벨 설정 화면). 마이그레이션 0091 전이면 missing에 테이블 이름을 담는다.
export async function loadPrintStalls(supabase: Client): Promise<{ batches: number; stalls: StallRecord[]; missing: string | null }> {
  const since = new Date(Date.now() - STALL_WINDOW_DAYS * 86_400_000).toISOString();
  const { rows, missing } = await rowsOrMissing(
    (async () => {
      const { data, error } = await supabase
        .from('label_print_batches')
        .select('id, order_date, kind, label_count, resumed_from, stalled_after, stall_light, stall_fixes, created_at')
        .gte('created_at', since)
        .order('created_at', { ascending: false });
      if (error) throw new Error(error.message);
      return data ?? [];
    })(),
  );
  return { ...summarizeStalls(rows), missing };
}
