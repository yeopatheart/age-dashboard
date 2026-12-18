import type { Metadata } from 'next';
import { requireMenu } from '@/lib/permissions/access';
import { DeviceTestClient } from './device-test-client';

export const metadata: Metadata = { title: '프린터 시험 · 계량' };

// 계량 메뉴 권한이 있는 계정만 연다(권한 없으면 requireMenu가 열 수 있는 첫 메뉴로 보낸다).
export default async function DeviceTestPage() {
  await requireMenu('weighing');
  return <DeviceTestClient />;
}
