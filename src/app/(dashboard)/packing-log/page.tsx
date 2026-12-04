import { createClient } from '@/lib/supabase/server';
import { PackingLogClient } from './packing-log-client';
import { can, requireMenu } from '@/lib/permissions/access';
import { loadPackingRows } from '@/lib/packing/load-rows';
import { todayKST, tomorrowKST } from '@/lib/order-date';
import { loadLabelConfirmMode } from '@/lib/labels/server';
import { loadStockAlert } from '@/lib/stock/server';

export default async function PackingLogPage({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const accessCheck = requireMenu('packing'); // 권한 확인도 다른 조회와 같이 보낸다(보호는 await로 확정)
  const { date } = await searchParams;
  const today = todayKST();
  const tomorrow = tomorrowKST(); // 박스 할당·라벨 출력은 내일 주문까지 미리 할 수 있다
  const orderDate = date && /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= tomorrow ? date : today;
  const supabase = await createClient();
  const [access, { rows, boxes, settings }, confirmMode] = await Promise.all([accessCheck, loadPackingRows(supabase, orderDate), loadLabelConfirmMode(supabase)]);

  // 박스 재고 알림(결정: docs/decisions/2026-12-05-box-stock-revision.md): 오늘·내일 날짜에서 취소를 뺀 모든 업체의 박스 할당이 제출된 순간부터, 박스 재고를 볼 수 있는 계정에만 띄운다.
  const needAssign = rows.filter((r) => !r.cancelled);
  const allSubmitted = needAssign.length > 0 && needAssign.every((r) => r.submitted);
  const stockAlert = allSubmitted && orderDate >= today && can(access, 'stock:view') ? await loadStockAlert(supabase, today, settings.boxStockAlertDays) : null;

  return <PackingLogClient orderDate={orderDate} today={today} tomorrow={tomorrow} allowPast={settings.allowPastOrderEdit} rows={rows} boxes={boxes} labelConfirmMode={confirmMode} stockAlert={stockAlert} canOrderStock={can(access, 'stock:edit')} />;
}
