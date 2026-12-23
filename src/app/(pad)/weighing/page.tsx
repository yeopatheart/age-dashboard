import type { Metadata } from 'next';
import { can, firstAllowedHref, requireMenu } from '@/lib/permissions/access';
import { createClient } from '@/lib/supabase/server';
import { todayKST } from '@/lib/order-date';
import { loadWeighLines } from '@/lib/weighing/load-lines';
import { loadWeighings, loadWeighMethods } from '@/lib/weighing/load-weighings';
import { recordsFromRows, unprintedJobs } from '@/lib/weighing/store';
import { loadWeighLabel } from '@/lib/weighing/label-settings-server';
import { rowsOrMissing, valueOrMissing } from '@/lib/supabase/missing-table';
import { WeighingPad } from './weighing-pad';

export const metadata: Metadata = { title: '계량' };

// 계량대 패드. 오늘 주문 가운데 저울에 올릴 줄(미·kg 단위)과 그날 저장한 무게 기록을 읽어 상품별로 보여 준다.
// 오늘 주문이면 직접 입력한 무게를 저장한다(mode 'live'). 지난 날짜(?date=2026-11-23)는 연습이고, 기록 표가 아직 없으면 마이그레이션을 안내한다.
// 오늘보다 뒤 날짜는 오늘로 본다.
export default async function WeighingPage({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const accessCheck = requireMenu('weighing');
  const { date } = await searchParams;
  const today = todayKST();
  const orderDate = date && /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= today ? date : today;
  const supabase = await createClient();
  const [access, lines, saved, methodResult, labelSettings] = await Promise.all([
    accessCheck,
    loadWeighLines(supabase, orderDate),
    rowsOrMissing(loadWeighings(supabase, orderDate)),
    valueOrMissing(loadWeighMethods(supabase)),
    loadWeighLabel(supabase),
  ]);
  const mode = saved.missing || methodResult.missing ? 'missing' : orderDate === today ? 'live' : 'past';
  const known = new Set(lines.map((l) => l.itemId));
  const records = recordsFromRows(saved.rows, known);
  const unprinted = mode === 'live' ? unprintedJobs(saved.rows, known) : []; // 오늘 저장은 했는데 라벨이 안 나간 기록
  // 머리줄의 설정 버튼은 "라벨 설정" 메뉴를 볼 수 있는 계정에만 보인다(계량대 전용 계정은 누르면 되돌아오므로 숨긴다).
  return <WeighingPad loadedAt={new Date().getTime()} lines={lines} initialRecords={records} initialMethods={methodResult.value ?? {}} unprinted={unprinted} labelSettings={labelSettings} mode={mode} orderDate={orderDate} exitHref={firstAllowedHref(access, 'weighing')} settingsHref={can(access, 'labels:view') ? '/labels' : null} />;
}
