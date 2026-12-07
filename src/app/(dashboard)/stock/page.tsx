import { Warehouse } from 'lucide-react';
import { createClient } from '@/lib/supabase/server';
import { can, requireMenu } from '@/lib/permissions/access';
import { todayKST } from '@/lib/order-date';
import { migrationsFor } from '@/lib/supabase/missing-table';
import { loadAppSettings } from '@/lib/settings-server';
import { loadStockData } from '@/lib/stock/server';
import { AdminHeader } from '@/components/admin/admin-kit';
import { MigrationNotice } from '@/components/migration-notice';
import { StockClient } from './stock-client';

// 박스 재고(결정: docs/decisions/2026-12-05-box-stock-revision.md). 처음에 박스를 전부 세어 입력(전수조사)하고, 그 뒤에는 박스 할당을 제출한 수만큼 자동으로 빼서
// 종류별 추정 재고·하루 소진 속도·재고 일수를 보여 준다. 오차가 쌓였다 싶으면 언제든 다시 세어 입력한다(재조사). 부족한 종류를 골라 주문 글을 만들고 발주·입고를 기록한다. 알림은 다음 단계다.
export default async function StockPage({ searchParams }: { searchParams: Promise<{ panel?: string }> }) {
  const access = await requireMenu('stock');
  const { panel } = await searchParams; // 박스 할당 화면의 알림에서 "발주하기"로 오면 발주 패널을 바로 연다
  const supabase = await createClient();
  const today = todayKST();
  const [data, settings] = await Promise.all([loadStockData(supabase, today), loadAppSettings(supabase)]);

  return (
    <div className="ak-page">
      <AdminHeader icon={<Warehouse size={20} />} title="박스 재고" sub="박스 종류별 남은 수량을 계산합니다. 처음에 한 번 전부 세어 입력하면, 이후에는 박스 할당을 제출한 수만큼 자동으로 뺍니다." />
      {data.missing && <MigrationNotice feature="박스 재고" migrations={migrationsFor([data.missing])} />}
      <StockClient rows={data.rows} history={data.history} unlinkedBoxes={data.unlinkedBoxes} today={today} canEdit={can(access, 'stock:edit') && !data.missing} targetDays={settings.boxStockTargetDays} alertDays={settings.boxStockAlertDays} companyName={settings.companyName} initialPanel={panel === 'order' ? 'order' : null} />
    </div>
  );
}
