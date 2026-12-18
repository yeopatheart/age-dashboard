'use client';

import type { ReactNode } from 'react';

// 패드 화면에서 여러 곳이 같이 쓰는 작은 조각.

export const fmt = (n: number): string => Math.round(n).toLocaleString('ko-KR');

// 상품 칸 왼쪽 띠 색. 상품 이름에서 정해서 항상 같은 색이 나온다(칠판의 상품 색과는 별개).
const PALETTE = ['#0d9488', '#2563eb', '#c2410c', '#7e22ce', '#be185d', '#4d7c0f', '#0369a1', '#a16207'];
export function productColor(name: string): string {
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + (ch.codePointAt(0) ?? 0)) >>> 0;
  return PALETTE[hash % PALETTE.length];
}

interface TopProps {
  title: string | null; // null이면 "상품 고르기"
  color?: string;
  onBack?: () => void;
  scaleConnected: boolean;
  onHelp: () => void;
  extra?: ReactNode; // 제목 바로 옆에 놓는 것(상품 고르기의 쪽 버튼)
}

// 머리줄: 평소엔 점만, 문제가 생기면 글자로 알린다. 높이 72px, 안의 버튼은 모두 52px.
export function PadTop({ title, color, onBack, scaleConnected, onHelp, extra }: TopProps) {
  return (
    <div className="flex h-[72px] items-center gap-[10px] bg-[#003057] px-7 text-white">
      {onBack && (
        <button
          type="button"
          onClick={onBack}
          className="inline-flex h-[52px] flex-none items-center whitespace-nowrap rounded-xl border-2 border-white/55 px-[18px] pb-[.12em] text-[22px] leading-none"
        >
          ← 상품 고르기
        </button>
      )}
      <div className="flex min-w-0 items-center gap-3 whitespace-nowrap text-[32px] font-bold leading-none">
        {title ? (
          <>
            <span className="h-[38px] w-3 flex-none rounded-md" style={{ background: color }} />
            <span>{title}</span>
          </>
        ) : (
          '상품 고르기'
        )}
      </div>
      {extra && <div className="ml-4 flex min-w-0 items-center gap-2">{extra}</div>}
      <div className="flex-1" />
      <span className="inline-flex h-[52px] flex-none items-center whitespace-nowrap rounded-full bg-[#fef3c7] px-4 pb-[.12em] text-[20px] font-bold leading-none text-[#92400e]">
        시험 중
      </span>
      {scaleConnected ? (
        <span className="inline-flex h-[52px] flex-none items-center gap-2 whitespace-nowrap rounded-full bg-white/10 px-[14px] pb-[.12em] text-[20px] leading-none">
          <i className="inline-block h-3 w-3 rounded-full bg-[#4ade80]" />
          저울
        </span>
      ) : (
        <span className="inline-flex h-[52px] flex-none items-center gap-2 whitespace-nowrap rounded-full bg-[#fee2e2] px-[14px] pb-[.12em] text-[20px] font-bold leading-none text-[#991b1b]">
          <i className="inline-block h-3 w-3 rounded-full bg-[#dc2626]" />
          저울 끊김
        </span>
      )}
      <button
        type="button"
        onClick={onHelp}
        className="inline-flex h-[52px] flex-none items-center whitespace-nowrap rounded-xl border-2 border-white/45 px-[18px] pb-[.12em] text-[20px] leading-none"
      >
        도움말
      </button>
    </div>
  );
}

// 머리줄 아래 본문 영역(좌우·아래 28px 여백).
export function PadBody({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`absolute inset-x-0 bottom-0 top-[72px] p-7 ${className}`}>{children}</div>;
}

export function HelpSheet({ onClose }: { onClose: () => void }) {
  const rows: [string, string][] = [
    ['1', '상품을 고르고, 생선을 저울에 올려요'],
    ['2', '화면에 나온 박스에 넣고, 저울에서 내려요'],
    ['3', '잘못 담았으면 10초 안에 [되돌리기]를 눌러요'],
    ['4', '저울이 안 되면 [무게 직접 입력]을 눌러 무게를 적어요'],
  ];
  return (
    <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/55">
      <div className="flex w-[880px] flex-col gap-6 rounded-[28px] bg-white p-10">
        <div className="text-[40px] font-black text-[#003057]">이것만 기억하세요</div>
        <div className="flex flex-col gap-4">
          {rows.map(([no, text]) => (
            <div key={no} className="flex items-center gap-5 text-[30px] font-bold">
              <span className="flex h-14 w-14 flex-none items-center justify-center rounded-full bg-[#003057] pb-[.12em] text-[32px] leading-none text-white">{no}</span>
              {text}
            </div>
          ))}
        </div>
        <div className="rounded-2xl bg-[#fef3c7] px-5 py-3 text-[26px] font-bold text-[#92400e]">지금은 시험 중이라 담아도 저장되지 않아요</div>
        <div className="flex flex-wrap gap-3 text-[24px] font-bold">
          <span className="rounded-full bg-[#dcfce7] px-5 pb-[calc(.5rem+.12em)] pt-2 text-[#166534]">초록 · 저장됐어요</span>
          <span className="rounded-full bg-[#fef3c7] px-5 pb-[calc(.5rem+.12em)] pt-2 text-[#92400e]">노랑 · 확인해 주세요</span>
          <span className="rounded-full bg-[#fee2e2] px-5 pb-[calc(.5rem+.12em)] pt-2 text-[#991b1b]">빨강 · 멈췄어요</span>
        </div>
        <button type="button" onClick={onClose} className="flex h-[88px] items-center justify-center rounded-3xl bg-[#003057] pb-[.12em] text-[36px] font-black leading-none text-white">
          알겠어요
        </button>
      </div>
    </div>
  );
}
