import type { Metadata } from 'next';
import { requireMenu } from '@/lib/permissions/access';
import { createClient } from '@/lib/supabase/server';
import { loadWeighLabel } from '@/lib/weighing/label-settings-server';
import { DeviceTestClient } from './device-test-client';

export const metadata: Metadata = { title: '프린터·저울 시험 · 계량' };

// 계량 메뉴 권한이 있는 계정만 연다(권한 없으면 requireMenu가 열 수 있는 첫 메뉴로 보낸다).
export default async function DeviceTestPage() {
  const accessCheck = requireMenu('weighing');
  const supabase = await createClient();
  const [, label] = await Promise.all([accessCheck, loadWeighLabel(supabase)]); // "라벨 설정 > 생선 라벨"에 저장한 값으로 시험 라벨을 그린다
  return <DeviceTestClient label={label} />;
}
