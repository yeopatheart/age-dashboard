'use client';

import Link from 'next/link';
import { ArrowLeft, CircleHelp, Printer, Settings, Unplug, Weight } from 'lucide-react';
import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react';
import { fitFontPx } from '@/lib/weighing/fit-text';
import { serialScale, useSerialScale } from '@/lib/weighing/use-serial-scale';
import { usePrinter } from '@/lib/weighing/use-printer';

// 패드 화면에서 여러 곳이 같이 쓰는 작은 조각.

// 머리줄의 설정 버튼이 가는 곳. 설정 메뉴 권한이 없는 계정(계량대 전용 계정)은 null이라 버튼이 안 보인다.
export const PadSettingsContext = createContext<string | null>(null);

// 저장하지 않는 연습 상태의 이름("시험 중" · "연습 · 지난 날짜" · "DB 업데이트 필요"). 오늘 주문을 저장하는 중이면 null이다.
export const PadModeContext = createContext<string | null>('시험 중');

export const fmt = (n: number): string => Math.round(n).toLocaleString('ko-KR');

// 상품 칸 왼쪽 띠 색. 상품 이름에서 정해서 항상 같은 색이 나온다(칠판의 상품 색과는 별개).
const PALETTE = ['#0d9488', '#2563eb', '#c2410c', '#7e22ce', '#be185d', '#4d7c0f', '#0369a1', '#a16207'];
export function productColor(name: string): string {
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + (ch.codePointAt(0) ?? 0)) >>> 0;
  return PALETTE[hash % PALETTE.length];
}

interface TopProps {
  title: string;
  color?: string; // 상품 색 띠(상품 화면에서만)
  back?: { label: string; onClick: () => void; iconOnly?: boolean }; // 왼쪽 끝의 돌아가기 버튼
  scaleConnected: boolean;
  onHelp: () => void;
  extra?: ReactNode; // 제목 바로 옆에 놓는 것(상품 고르기의 쪽 버튼)
}

// 머리줄: 오른쪽 저울·설정·도움말은 아이콘 하나씩(52px 정사각). 저울은 평소 초록 점, 끊기면 빨간 바탕과 끊긴 플러그. 높이 72px.
const ICON_BTN = 'inline-flex h-[52px] w-[52px] flex-none items-center justify-center rounded-xl border-2 border-white/45 text-white';

export function PadTop({ title, color, back, scaleConnected, onHelp, extra }: TopProps) {
  const settingsHref = useContext(PadSettingsContext);
  const modeLabel = useContext(PadModeContext);
  // 제목이 시계·아이콘과 겹치지 않게 남는 폭에 맞춰 글자를 줄인다(말줄임 없음). 쪽 버튼이 있으면 그 자리는 쪽 버튼이 줄어든다.
  const titleW = 1284 - (back?.iconOnly ? 62 : back ? 200 : 0) - (color ? 24 : 0) - 330 - (settingsHref ? 62 : 0) - (modeLabel ? 230 : 0);
  return (
    <div className="flex h-[72px] items-center gap-[10px] bg-[#003057] px-7 text-white">
      {back?.iconOnly && (
        <button type="button" onClick={back.onClick} aria-label={back.label} title={back.label} className={ICON_BTN}>
          <ArrowLeft size={32} strokeWidth={2.6} />
        </button>
      )}
      {back && !back.iconOnly && (
        <button
          type="button"
          onClick={back.onClick}
          className="inline-flex h-[52px] flex-none items-center whitespace-nowrap rounded-xl border-2 border-white/55 px-[18px] pb-[.12em] text-[22px] leading-none"
        >
          ← {back.label}
        </button>
      )}
      <div className="flex flex-none items-center gap-3 whitespace-nowrap font-bold leading-none" style={{ fontSize: fitFontPx(title, titleW, 32, 18) }}>
        {color && <span className="h-[38px] w-3 flex-none rounded-md" style={{ background: color }} />}
        <span>{title}</span>
      </div>
      {extra && <div className="ml-4 flex min-w-0 items-center gap-2 overflow-x-auto">{extra}</div>}
      <div className="flex-1" />
      {modeLabel && (
        <span className="inline-flex h-[52px] flex-none items-center whitespace-nowrap rounded-full bg-[#fef3c7] px-4 pb-[.12em] text-[20px] font-bold leading-none text-[#92400e]">
          {modeLabel}
        </span>
      )}
      <Clock />
      <PrinterButton />
      <ScaleButton connected={scaleConnected} />
      {settingsHref && (
        <Link href={settingsHref} aria-label="라벨 설정으로 이동" title="라벨 설정" className={ICON_BTN}>
          <Settings size={28} strokeWidth={2.2} />
        </Link>
      )}
      <button type="button" onClick={onHelp} aria-label="도움말" title="도움말" className={ICON_BTN}>
        <CircleHelp size={30} strokeWidth={2.2} />
      </button>
    </div>
  );
}

// 머리줄의 시계(24시간, 분까지). 전체 화면에서는 기기의 시계가 안 보여서 둔다.
const clockText = (): string => new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false });
function subscribeClock(onChange: () => void) {
  const timer = setInterval(onChange, 1000); // 글자가 달라졌을 때만 다시 그린다
  return () => clearInterval(timer);
}
function Clock() {
  const now = useSyncExternalStore(subscribeClock, clockText, () => '');
  return (
    <span role="timer" aria-label="지금 시각" className="flex-none whitespace-nowrap px-2 pt-[.09em] text-[34px] font-black leading-none tabular-nums">
      {now}
    </span>
  );
}

// 머리줄의 저울 아이콘: 무게가 들어오면 초록 점, 여는 중이면 노란 점, 아니면 빨간 바탕과 끊긴 플러그. 누르면 저울에 연결한다.
function ScaleButton({ connected }: { connected: boolean }) {
  const { status } = useSerialScale();
  const connecting = status === 'connecting';
  const good = connected || connecting;
  const Icon = good ? Weight : Unplug;
  const label = connected ? '저울 연결됨' : connecting ? '저울 연결 중' : status === 'unsupported' ? '이 브라우저는 저울을 못 써요' : '저울 연결하기';
  return (
    <button
      type="button"
      onClick={() => void serialScale.connect()}
      disabled={good || status === 'unsupported'}
      aria-label={label}
      title={label}
      className={`relative inline-flex h-[52px] w-[52px] flex-none items-center justify-center rounded-xl ${good ? 'bg-white/10 text-white' : 'bg-[#fee2e2] text-[#991b1b]'}`}
    >
      <Icon size={30} strokeWidth={2.2} />
      <i className={`absolute right-[6px] top-[6px] h-[13px] w-[13px] rounded-full border-2 ${good ? 'border-[#003057]' : 'border-[#fee2e2]'} ${connected ? 'bg-[#4ade80]' : connecting ? 'bg-[#facc15]' : 'bg-[#dc2626]'}`} />
    </button>
  );
}

// 머리줄의 프린터 아이콘: 연결되면 초록 점, 연결 중이면 노란 점, 아니면 빨간 바탕. 줄 서 있는 라벨 수가 숫자로 붙는다. 누르면 프린터에 연결한다.
function PrinterButton() {
  const { printer, snap } = usePrinter();
  const ready = snap.status === 'ready';
  const connecting = snap.status === 'connecting';
  const waiting = snap.queue.length;
  const label = ready ? '프린터 연결됨' : connecting ? '프린터 연결 중' : snap.status === 'unsupported' ? '이 브라우저는 프린터를 못 써요' : '프린터 연결하기';
  return (
    <button
      type="button"
      onClick={() => void printer.connect()}
      disabled={ready || connecting || snap.status === 'unsupported'}
      aria-label={label}
      title={label}
      className={`relative inline-flex h-[52px] w-[52px] flex-none items-center justify-center rounded-xl ${ready || connecting ? 'bg-white/10 text-white' : 'bg-[#fee2e2] text-[#991b1b]'}`}
    >
      <Printer size={30} strokeWidth={2.2} />
      <i className={`absolute right-[6px] top-[6px] h-[13px] w-[13px] rounded-full border-2 ${ready || connecting ? 'border-[#003057]' : 'border-[#fee2e2]'} ${ready ? 'bg-[#4ade80]' : connecting ? 'bg-[#facc15]' : 'bg-[#dc2626]'}`} />
      {waiting > 0 && (
        <b className="absolute -bottom-[6px] -right-[6px] flex h-[26px] min-w-[26px] items-center justify-center rounded-full bg-[#facc15] px-[6px] pb-[.1em] text-[18px] font-black leading-none text-[#713f12]">{waiting}</b>
      )}
    </button>
  );
}

// 머리줄 아래 본문 영역(좌우·아래 28px 여백).
export function PadBody({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`absolute inset-x-0 bottom-0 top-[72px] p-7 ${className}`}>{children}</div>;
}

// 왼쪽 아래에 쌓이는 알림 띠: 할 일 한 문장과 버튼 하나. 누를 때까지 남아 있다.
export function Notice({ tone, button, onClick, children }: { tone: 'red' | 'amber'; button: string; onClick: () => void; children: ReactNode }) {
  const red = tone === 'red';
  return (
    <div className={`flex items-center gap-4 rounded-2xl py-3 pl-6 pr-3 text-[26px] font-bold leading-snug text-white ${red ? 'bg-[#991b1b]' : 'bg-[#92400e]'}`}>
      <span className="break-keep">{children}</span>
      <button type="button" onClick={onClick} className={`flex h-[60px] flex-none items-center whitespace-nowrap rounded-xl bg-white px-6 pb-[.1em] text-[26px] font-black leading-none ${red ? 'text-[#991b1b]' : 'text-[#92400e]'}`}>
        {button}
      </button>
    </div>
  );
}

export function HelpSheet({ onClose }: { onClose: () => void }) {
  const modeLabel = useContext(PadModeContext);
  const rows: [string, string][] = [
    ['1', '상품을 고르고, 생선을 저울에 올려요'],
    ['2', '화면에 나온 박스에 넣고, 저울에서 내려요'],
    ['3', '잘못 담았으면 10초 안에 [되돌리기]를 눌러요'],
    ['4', '저울이 안 되면 [직접 입력]을 눌러 무게를 적어요'],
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
        {modeLabel ? (
          <div className="rounded-2xl bg-[#fef3c7] px-5 py-3 text-[26px] font-bold text-[#92400e]">지금은 {modeLabel} 상태라 담아도 저장되지 않아요</div>
        ) : (
          <div className="rounded-2xl bg-[#dcfce7] px-5 py-3 text-[26px] font-bold text-[#166534]">무게가 정해지면 라벨이 나오고, 담거나 내리면 저장돼요</div>
        )}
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
