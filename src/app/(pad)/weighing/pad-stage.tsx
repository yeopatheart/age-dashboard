'use client';

import { useSyncExternalStore, type ReactNode } from 'react';

// 패드 화면은 5:3(1340×800) 기준 화면 하나를 만들고, 기기 화면 크기에 맞춰 같은 비율로 늘리거나 줄인다.
// (갤럭시 탭 A7 Lite 가로 화면 기준. 기기가 다르면 위아래나 좌우에 검은 띠가 생긴다.)
export const STAGE_W = 1340;
export const STAGE_H = 800;

function subscribe(onChange: () => void) {
  window.addEventListener('resize', onChange);
  return () => window.removeEventListener('resize', onChange);
}
const getScale = () => Math.min(window.innerWidth / STAGE_W, window.innerHeight / STAGE_H);
const getServerScale = () => 1;

export function PadStage({ children }: { children: ReactNode }) {
  const scale = useSyncExternalStore(subscribe, getScale, getServerScale);
  return (
    <div className="fixed inset-0 flex items-center justify-center overflow-hidden bg-black">
      <div className="relative overflow-hidden" style={{ width: STAGE_W * scale, height: STAGE_H * scale }}>
        <div
          className="absolute left-0 top-0 select-none bg-[#f5f7fa] text-[#1a1a2e]"
          style={{ width: STAGE_W, height: STAGE_H, transform: `scale(${scale})`, transformOrigin: '0 0' }}
        >
          {children}
        </div>
      </div>
    </div>
  );
}
