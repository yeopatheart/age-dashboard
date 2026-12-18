import type { Metadata } from 'next';
import { can, requireMenu } from '@/lib/permissions/access';
import { createClient } from '@/lib/supabase/server';
import { todayKST } from '@/lib/order-date';
import { loadWeighLines } from '@/lib/weighing/load-lines';
import { WeighingClient } from './weighing-client';

export const metadata: Metadata = { title: '계량' };

// 계량대 패드. 오늘 주문 가운데 저울에 올릴 줄(미·kg 단위)을 읽어 상품별로 보여 준다. 읽기만 하고 아직 저장하지 않는다.
// 시험 때 지난 날짜를 보려면 주소 뒤에 ?date=2026-11-23 처럼 붙인다(오늘보다 뒤 날짜는 오늘로 본다).
export default async function WeighingPage({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const accessCheck = requireMenu('weighing');
  const { date } = await searchParams;
  const today = todayKST();
  const orderDate = date && /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= today ? date : today;
  const supabase = await createClient();
  const [access, lines] = await Promise.all([accessCheck, loadWeighLines(supabase, orderDate)]);
  // 머리줄의 설정 버튼은 "라벨 설정" 메뉴를 볼 수 있는 계정에만 보인다(계량대 전용 계정은 누르면 되돌아오므로 숨긴다).
  return <WeighingClient lines={lines} settingsHref={can(access, 'labels:view') ? '/labels' : null} />;
}
