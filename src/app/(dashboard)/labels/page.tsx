import { createClient } from '@/lib/supabase/server';
import { loadAppSettings } from '@/lib/settings-server';
import { loadLabelConfirmMode, loadLabelDesigns, loadLabelMargin, loadLabelRotate, loadPrintStalls } from '@/lib/labels/server';
import { migrationsFor } from '@/lib/supabase/missing-table';
import { MigrationNotice } from '@/components/migration-notice';
import { LabelsClient } from './labels-client';
import { PrintStalls } from './print-stalls';
import { LabelKindTabs } from './label-kind-tabs';
import { WeighLabelSettingsView } from './weigh-label-settings';
import { loadWeighLabel } from '@/lib/weighing/label-settings-server';
import { requireMenu } from '@/lib/permissions/access';

export default async function LabelsPage({ searchParams }: { searchParams: Promise<{ kind?: string }> }) {
  const accessCheck = requireMenu('labels'); // 권한 확인도 다른 조회와 같이 보낸다(보호는 await로 확정)
  const supabase = await createClient();
  const { kind } = await searchParams;
  if (kind === 'fish') {
    const [, weighLabel] = await Promise.all([accessCheck, loadWeighLabel(supabase)]);
    return <WeighLabelSettingsView initial={weighLabel} tabs={<LabelKindTabs current="fish" />} />;
  }
  const [, library, settings, marginMm, rotate, confirmMode, stalls] = await Promise.all([accessCheck, loadLabelDesigns(supabase), loadAppSettings(supabase), loadLabelMargin(supabase), loadLabelRotate(supabase), loadLabelConfirmMode(supabase), loadPrintStalls(supabase)]);
  if (library.missing) return <MigrationNotice feature="라벨 디자인 보관함" migrations={migrationsFor([library.missing])} />;
  return <LabelsClient initialDesigns={library.designs} initialActiveId={library.activeId} company={settings.companyName} contact={settings.contactPhone} initialMarginMm={marginMm} initialRotate={rotate} initialConfirmMode={confirmMode} printStalls={<PrintStalls {...stalls} />} tabs={<LabelKindTabs current="box" />} />;
}
