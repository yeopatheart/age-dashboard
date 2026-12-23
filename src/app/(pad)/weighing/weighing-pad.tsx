'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState, type ComponentProps } from 'react';
import { PadStage } from './pad-stage';
import { WeighingClient } from './weighing-client';

// 마지막으로 떠난 화면이 읽었던 데이터의 시각. 기기의 뒤로가기로 돌아오면 브라우저가 그 옛 데이터를 그대로 다시 준다.
let leftLoadedAt: number | null = null;

// 뒤로가기로 돌아왔을 때 옛 기록을 보여 주지 않는다(방금 저장한 기록이 안 보이면 같은 생선을 두 번 담게 된다). 새 데이터가 올 때까지 기다렸다가 연다.
// 한 번 연 뒤에는 데이터가 다시 와도 화면을 새로 만들지 않는다(재던 무게가 사라지지 않게).
export function WeighingPad({ loadedAt, ...props }: ComponentProps<typeof WeighingClient> & { loadedAt: number }) {
  const router = useRouter();
  const [staleAt] = useState(() => (leftLoadedAt === loadedAt ? loadedAt : null));
  useEffect(() => {
    if (staleAt !== null) router.refresh();
  }, [staleAt, router]);
  useEffect(
    () => () => {
      leftLoadedAt = loadedAt;
    },
    [loadedAt],
  );
  if (staleAt !== loadedAt) return <WeighingClient {...props} />;
  return (
    <PadStage>
      <div className="flex h-full flex-col items-center justify-center gap-8">
        <div className="text-[48px] font-black leading-tight text-[#003057]">기록을 다시 불러오는 중…</div>
        <button type="button" onClick={() => router.refresh()} className="flex h-[88px] items-center justify-center rounded-3xl border-[3px] border-[#003057] bg-white px-12 pb-[.12em] text-[32px] font-bold leading-none text-[#003057]">
          다시 불러오기
        </button>
      </div>
    </PadStage>
  );
}
