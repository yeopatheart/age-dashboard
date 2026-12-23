import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/types/database';
import { rowsOrMissing, valueOrMissing } from '@/lib/supabase/missing-table';
import { hideUnweighed, type WeighDay } from './lines';
import { loadWeighLines } from './load-lines';
import { loadShortages, loadUnweighed, loadWeighings } from './load-weighings';
import type { LabelJob } from './print-queue';
import type { WeighRecord } from './session';
import type { Shortages } from './shortage';
import { recordsFromRows, unprintedJobs } from './store';

// 계량 화면이 열릴 때와, 열어 둔 동안 주문이 바뀔 때마다 다시 받는 하루치 데이터.
export interface PadDay {
  day: WeighDay;
  records: WeighRecord[];
  unprinted: LabelJob[]; // 저장은 됐는데 라벨이 안 나간 기록
  shortages: Shortages; // 물량이 모자라 주문보다 적게 주기로 한 줄
  missing: string | null; // 기록 표가 아직 없으면 그 이름(마이그레이션 전)
}

export async function loadPadDay(supabase: SupabaseClient<Database>, orderDate: string): Promise<PadDay> {
  const [allOrders, saved, shortages, unweighed] = await Promise.all([
    loadWeighLines(supabase, orderDate),
    rowsOrMissing(loadWeighings(supabase, orderDate)),
    valueOrMissing(loadShortages(supabase, orderDate)),
    valueOrMissing(loadUnweighed(supabase)),
  ]);
  const records = recordsFromRows(saved.rows);
  const day = hideUnweighed(allOrders, unweighed.value ?? [], records.map((r) => r.product));
  return { day, records, unprinted: unprintedJobs(saved.rows, new Set(day.lines.map((l) => l.itemId))), shortages: shortages.value ?? {}, missing: saved.missing ?? shortages.missing };
}
