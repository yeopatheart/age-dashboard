import type { Metadata } from 'next';
import Link from 'next/link';
import { requireMenu } from '@/lib/permissions/access';

export const metadata: Metadata = { title: '계량' };

// 계량대 패드의 첫 화면 자리. 지금은 프린터 시험으로 가는 길만 둔다(계량 화면은 다음 PR).
export default async function WeighingPage() {
  await requireMenu('weighing');
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 p-6 text-slate-900">
      <h1 className="text-3xl font-extrabold">계량</h1>
      <p className="text-lg text-slate-600">계량 화면은 준비 중이에요. 먼저 라벨 프린터가 연결되는지 시험할 수 있어요.</p>
      <Link
        href="/weighing/device-test"
        className="flex min-h-20 items-center justify-center rounded-2xl bg-[#003057] px-6 text-2xl font-bold text-white"
      >
        프린터 시험
      </Link>
    </main>
  );
}
