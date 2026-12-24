// 라벨 일괄 출력 기록과 "이어서 출력"의 순수 규칙. DB·화면 어디서나 쓸 수 있게 접근 코드는 넣지 않는다.
// 흐름은 supabase/migrations/0091_label_print_batches.sql 맨 위 설명 참고.

// all = 없앤 "전체 다시 출력"(2026-12-24)의 기록. 새로 쓰지는 않고 남아 있는 행을 읽을 때만 나온다.
export type BatchKind = 'new' | 'all' | 'resume';

// 프린터로 보낸 라벨 한 장. business·terminal은 라벨에 찍힌 글자 그대로다(작업자가 손에 든 라벨과 맞춰 본다).
export interface BatchItem {
  daily_business_id: string;
  seq: number;
  business: string;
  terminal: string;
}

export function parseBatchItems(value: unknown): BatchItem[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((v: unknown) => {
    if (typeof v !== 'object' || v === null) return [];
    const { daily_business_id, seq, business, terminal } = v as Record<string, unknown>;
    if (typeof daily_business_id !== 'string' || typeof seq !== 'number') return [];
    return [{ daily_business_id, seq, business: typeof business === 'string' ? business : '', terminal: typeof terminal === 'string' ? terminal : '' }];
  });
}

// 앞에서부터 printed장이 나왔을 때 이어서 뽑을 라벨. 남은 것이 없거나 장수가 맞지 않으면 null.
export function remainingItems(items: BatchItem[], printed: number): BatchItem[] | null {
  if (!Number.isInteger(printed) || printed < 0 || printed >= items.length) return null;
  return items.slice(printed);
}

// 업체 카드별로 묶는다(보낸 순서 유지).
export function groupByCard(items: BatchItem[]): { dailyBusinessId: string; business: string; seqs: number[] }[] {
  const groups = new Map<string, { dailyBusinessId: string; business: string; seqs: number[] }>();
  for (const item of items) {
    const group = groups.get(item.daily_business_id);
    if (group) group.seqs.push(item.seq);
    else groups.set(item.daily_business_id, { dailyBusinessId: item.daily_business_id, business: item.business, seqs: [item.seq] });
  }
  return [...groups.values()];
}

// 멈췄을 때 묻는 두 가지. 값은 0091의 check 제약과 같아야 한다.
export const STALL_LIGHTS = [
  { key: 'red_blink', label: '빨간불 깜빡임' },
  { key: 'red_on', label: '빨간불 계속 켜짐' },
  { key: 'blue', label: '파란불' },
  { key: 'purple', label: '보라색불' },
  { key: 'off', label: '불 꺼짐' },
  { key: 'unknown', label: '못 봤어요' },
] as const;
export const STALL_FIXES = [
  { key: 'queue', label: '컴퓨터에서 인쇄 이력 삭제' },
  { key: 'power', label: '프린터 껐다 켬' },
  { key: 'paper', label: '라벨 다시 끼움' },
  { key: 'cover', label: '덮개 열었다 닫음' },
  { key: 'cable', label: '선 다시 꽂음' },
  { key: 'none', label: '아무것도 안 함' },
] as const;
export type StallLight = (typeof STALL_LIGHTS)[number]['key'];
export type StallFix = (typeof STALL_FIXES)[number]['key'];

export const isStallLight = (v: unknown): v is StallLight => STALL_LIGHTS.some((l) => l.key === v);
export const isStallFix = (v: unknown): v is StallFix => STALL_FIXES.some((f) => f.key === v);

// 멈춤 기록 표의 한 줄
export interface StallRecord {
  id: string;
  orderDate: string;
  sentAt: string; // 멈춘 출력을 보낸 시각
  resumedAt: string; // 이어서 출력한 시각
  sentCount: number;
  stalledAfter: number;
  light: string | null;
  fixes: string[];
}

export interface BatchRow {
  id: string;
  order_date: string;
  kind: BatchKind;
  label_count: number;
  resumed_from: string | null;
  stalled_after: number | null;
  stall_light: string | null;
  stall_fixes: string[] | null;
  created_at: string;
}

// 최근 출력 행들에서 멈춤 기록(새것부터)과 일괄 출력 횟수(이어서 출력은 세지 않는다)를 만든다.
export function summarizeStalls(rows: BatchRow[]): { batches: number; stalls: StallRecord[] } {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const stalls = rows.flatMap((r) => {
    const sent = r.resumed_from ? byId.get(r.resumed_from) : undefined;
    if (!sent || r.stalled_after === null) return [];
    return [{ id: r.id, orderDate: r.order_date, sentAt: sent.created_at, resumedAt: r.created_at, sentCount: sent.label_count, stalledAfter: r.stalled_after, light: r.stall_light, fixes: r.stall_fixes ?? [] }];
  });
  stalls.sort((a, b) => b.resumedAt.localeCompare(a.resumedAt));
  return { batches: rows.filter((r) => r.kind !== 'resume').length, stalls };
}

export const lightLabel = (key: string | null) => STALL_LIGHTS.find((l) => l.key === key)?.label ?? '기록 없음';
export const fixLabels = (keys: string[]) => STALL_FIXES.filter((f) => keys.includes(f.key)).map((f) => f.label).join(', ') || '기록 없음';
