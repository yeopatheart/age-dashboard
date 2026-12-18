'use client';

import { estimateEm, fitFontPx, gridLayout } from '@/lib/weighing/fit-text';
import type { ProductTile, WeighLine } from '@/lib/weighing/lines';
import { boxNoOf, customersLeft, isLineDone, leftOf, needOf, savesOf, type Fit, type RankedLine, type WeighRecord } from '@/lib/weighing/session';
import { fmt, PadBody, PadTop, productColor } from './pad-ui';

const unitText = (tile: ProductTile): string => (tile.unit === 'kg' ? 'g' : '미');

const FIT_TAG: Record<Fit, string> = { ok: '맞음 ✓', free: '요구 없음', bad: '안 맞음' };

// ───────── 고객 칸 목록(스크롤 없이 한 화면, 많으면 자동으로 작아진다. 이름은 끝까지 보인다) ─────────
export interface CustomerItem {
  key: string;
  name: string;
  box: number | null;
  done: boolean;
  line1: string; // 한 줄 칸에서 이름 옆에 붙는 짧은 글
  line2: string; // 두 줄 칸의 둘째 줄
}

function CustomerGrid({ items, width, height, onPick }: { items: CustomerItem[]; width: number; height: number; onPick?: (key: string) => void }) {
  const gap = items.length > 20 ? 10 : items.length > 8 ? 12 : 16;
  const g = gridLayout(Math.max(1, items.length), width, height, gap, items.length > 20 ? 3.8 : 3.0);
  const two = g.cellH >= 76;
  const dense = g.cellH < 56;
  const padX = two ? 16 : dense ? 10 : 14;
  const padY = two ? 10 : dense ? 3 : 6;
  const innerGap = dense ? 8 : 12;
  const badge = dense ? Math.max(24, Math.round(g.cellH - 14)) : Math.max(34, Math.min(72, Math.round(g.cellH * 0.6)));
  const textW = g.cellW - 6 - 2 * padX - badge - innerGap;
  const nameMax = two ? Math.min(32, Math.floor((g.cellH - 6 - 2 * padY) / 2.465)) : Math.min(26, Math.floor((g.cellH - 6 - 2 * padY) / 1.45));
  return (
    <div
      className="grid h-full"
      style={{ gap, gridTemplateColumns: `repeat(${g.cols}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${g.rows}, minmax(0, 1fr))` }}
    >
      {items.map((item) => {
        // 한 줄 칸은 이름 옆에 수량·표시가 같이 놓이므로 그만큼을 빼고 이름 크기를 정한다.
        const subShare = two || !item.line1 ? 0 : Math.round(estimateEm(item.line1) * nameMax * 0.8) + 10;
        // 이름이 한 줄에 최소 크기로도 안 들어가는 긴 이름은 압축형: 번호·여백을 줄여 이름을 두 줄까지 쓴다(말줄임 없이 끝까지 보인다).
        const compact = two && estimateEm(item.name) * 18 > textW * 0.9;
        const bSz = compact ? 36 : badge;
        const iGap = compact ? 8 : innerGap;
        const pX = compact ? 10 : padX;
        const pY = compact ? 4 : padY;
        const tW = compact ? g.cellW - 6 - 2 * pX - bSz - iGap : textW;
        const nameFont = compact
          ? fitFontPx(item.name, tW * 2 * 0.85, Math.min(nameMax, 21), 15)
          : fitFontPx(item.name, (textW - subShare) * 0.9, nameMax, two ? 18 : dense ? 13 : 16);
        const subFont = compact ? fitFontPx(item.line2, tW, 14, 12) : fitFontPx(item.line2, textW, Math.round(nameMax * 0.7), 14);
        const body = (
          <>
            <span
              className="flex flex-none items-center justify-center rounded-xl bg-slate-600 font-black leading-none text-white"
              style={{ width: bSz, height: bSz, fontSize: Math.round(bSz * 0.6) }}
            >
              {item.box ?? '?'}
            </span>
            <span className="min-w-0 flex-1 text-left">
              <span className="block font-bold leading-[1.25]" style={{ fontSize: nameFont }}>
                {item.name}
                {!two && item.line1 && <span className="ml-2 whitespace-nowrap font-normal text-slate-500" style={{ fontSize: Math.max(12, Math.round(nameFont * 0.8)) }}>{item.line1}</span>}
              </span>
              {two && (
                <span className="block leading-[1.3] text-slate-500" style={{ fontSize: subFont }}>
                  {item.line2}
                </span>
              )}
            </span>
          </>
        );
        const cls = `flex min-h-0 min-w-0 items-center overflow-hidden rounded-2xl border-2 text-[#1a1a2e] ${item.done ? 'border-slate-300 bg-slate-100 opacity-55' : 'border-slate-300 bg-white'}`;
        const style = { gap: iGap, padding: `${pY}px ${pX}px` };
        return onPick && !item.done ? (
          <button key={item.key} type="button" onClick={() => onPick(item.key)} className={`${cls} border-[3px]`} style={style}>
            {body}
          </button>
        ) : (
          <div key={item.key} className={cls} style={style}>
            {body}
          </div>
        );
      })}
    </div>
  );
}

function lineItem(line: WeighLine, records: WeighRecord[], fit: Fit | null): CustomerItem {
  const done = isLineDone(line, records);
  const tag = done ? '끝' : fit ? FIT_TAG[fit] : '';
  const orderText = `${fmt(line.quantity)}미`;
  const mark = done || !fit ? '' : fit === 'ok' ? ' ✓' : fit === 'bad' ? ' ⚠' : '';
  return {
    key: line.itemId,
    name: line.customer,
    box: boxNoOf(line, savesOf(records, line.itemId)),
    done,
    line1: done ? '끝' : `${orderText}${mark}`,
    line2: tag ? `${orderText} · ${tag}` : orderText,
  };
}

// ───────── 2. 저울 대기 ─────────
export function WaitScreen({ tile, records, scaleConnected, weightG, zeroCheck, onManual, onBack, onHelp }: {
  tile: ProductTile;
  records: WeighRecord[];
  scaleConnected: boolean;
  weightG: number;
  zeroCheck: boolean; // 영점 확인이 필요한 가벼운 무게
  onManual: () => void; // 저울을 못 쓸 때 무게를 손으로 입력
  onBack: () => void;
  onHelp: () => void;
}) {
  const color = productColor(tile.name);
  const left = leftOf(tile, records);
  const customers = customersLeft(tile, records);
  return (
    <>
      <PadTop title={tile.name} color={color} onBack={onBack} scaleConnected={scaleConnected} onHelp={onHelp} />
      <PadBody className="flex flex-col items-center justify-center gap-6">
        <div className="flex w-[760px] flex-col items-center gap-6">
          <div className="flex items-center gap-3 rounded-full border-[3px] bg-white px-6 pb-[calc(.5rem+.12em)] pt-2 text-[30px] font-bold" style={{ borderColor: color }}>
            <i className="h-4 w-4 rounded-full" style={{ background: color }} />
            {tile.name}
          </div>
          {!scaleConnected ? (
            <>
              <div className="text-[64px] font-black leading-[1.1] text-[#991b1b]">저울이 연결되지 않았어요</div>
              <div className="rounded-2xl bg-[#fee2e2] px-8 py-4 text-center text-[28px] font-bold leading-snug text-[#991b1b]">
                저울과 패드 사이 선을 확인해 주세요
                <br />
                연결되면 저절로 이어져요
              </div>
              <button
                type="button"
                onClick={onManual}
                className="flex h-[96px] items-center justify-center rounded-3xl bg-[#f59e0b] px-12 pb-[.12em] text-[38px] font-black leading-none text-[#1a1a2e]"
              >
                무게를 직접 입력할게요
              </button>
            </>
          ) : (
            <>
              <svg width="92" height="92" viewBox="0 0 96 96" fill="none" aria-hidden="true">
                <rect x="8" y="66" width="80" height="22" rx="8" fill="#003057" />
                <path d="M48 8v38M31 30l17 17 17-17" stroke="#2563eb" strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <div className="text-[72px] font-black leading-[1.1]">저울에 올려 주세요</div>
              <div className="flex gap-5">
                <div className="flex min-w-[300px] flex-col gap-1 rounded-3xl border-[3px] border-slate-200 bg-white px-8 py-4">
                  <span className="text-[24px] text-slate-500">남은 양</span>
                  <span className="text-[56px] font-black leading-none">
                    {fmt(left)}
                    <small className="ml-2 text-[28px] font-bold text-slate-600">{unitText(tile)}</small>
                  </span>
                </div>
                <div className="flex min-w-[300px] flex-col gap-1 rounded-3xl border-[3px] border-slate-200 bg-white px-8 py-4">
                  <span className="text-[24px] text-slate-500">남은 고객</span>
                  <span className="text-[56px] font-black leading-none">
                    {customers}
                    <small className="ml-2 text-[28px] font-bold text-slate-600">곳</small>
                  </span>
                </div>
              </div>
              {zeroCheck ? (
                <div className="rounded-2xl border-[3px] border-[#f59e0b] bg-[#fef3c7] px-6 py-3 text-[26px] font-bold text-[#78350f]">
                  ⚠ 영점 확인 · 표시부에서 0을 맞춰 주세요 ({fmt(weightG)}g)
                </div>
              ) : (
                <div className="text-[26px] text-slate-600">생선을 올리면 무게를 보고 넣을 고객을 알려 드려요</div>
              )}
              <button
                type="button"
                onClick={onManual}
                className="flex h-[72px] items-center justify-center rounded-2xl border-[3px] border-slate-400 bg-white px-10 pb-[.12em] text-[28px] font-bold leading-none text-slate-700"
              >
                저울이 안 될 때 · 무게 직접 입력
              </button>
            </>
          )}
        </div>
      </PadBody>
    </>
  );
}

// ───────── 3·4. 재는 중 → 넣을 곳 추천 ─────────
export function WeighScreen({ tile, records, phase, weightG, manual, ranked, chosen, finished, scaleConnected, onPick, onConfirm, onManual, onCancelManual, onBack, onHelp }: {
  tile: ProductTile;
  records: WeighRecord[];
  phase: 'measuring' | 'rec';
  weightG: number;
  manual: boolean; // 손으로 입력한 무게인지
  ranked: RankedLine[];
  chosen: RankedLine | null;
  finished: WeighLine[]; // 이미 다 담은 줄(회색으로 보여 준다)
  scaleConnected: boolean;
  onPick: (itemId: string) => void;
  onConfirm: () => void;
  onManual: () => void; // 무게 직접 입력(새로 입력하거나 고친다)
  onCancelManual: () => void; // 손으로 넣은 무게를 지우고 저울로 돌아간다
  onBack: () => void;
  onHelp: () => void;
}) {
  const color = productColor(tile.name);
  const measuring = phase === 'measuring';
  const others = ranked.filter((r) => !chosen || r.line.itemId !== chosen.line.itemId);
  const altCount = others.length + finished.length;
  // 위 카드 높이: 아래 고객 칸이 많을수록 낮춘다.
  const topH = altCount <= 8 ? 384 : altCount <= 20 ? 336 : 296;
  const btnH = topH >= 380 ? 100 : topH >= 330 ? 88 : 76;
  const boxSize = Math.min(200, topH - 8 - 40 - 30 - 32 - btnH);
  const gridH = 672 - topH - 24 - 44;
  const warn = !measuring && chosen?.fit === 'bad';

  const items: CustomerItem[] = [
    ...others.map((r) => lineItem(r.line, records, measuring ? null : r.fit)),
    ...finished.map((l) => lineItem(l, records, null)),
  ];

  const weightText = fmt(weightG);
  const weightFont = fitFontPx(`${weightText}g`, 426, topH >= 380 ? 124 : topH >= 330 ? 108 : 88, 56);
  const cardW = 1284 - 480 - 24; // 오른쪽 카드 폭
  const textW = cardW - 8 - 48 - boxSize - 24;

  let title = '잠시만요';
  let line1 = '안정되면 넣을 곳을 알려 드려요';
  let line2 = '';
  if (!measuring && chosen) {
    const l = chosen.line;
    const need = needOf(l);
    title = l.customer;
    line1 = need > 1 ? `${tile.name} ${fmt(l.quantity)}미 · 박스 ${need}개 중 ${savesOf(records, l.itemId) + 1}번째` : `${tile.name} ${fmt(l.quantity)}미`;
    const per = `마리당 평균 ${fmt(chosen.avgG)}g`;
    const want = l.size ? `${l.size.minG != null ? fmt(l.size.minG) : ''}~${l.size.maxG != null ? fmt(l.size.maxG) : ''}g` : '';
    line2 = chosen.fit === 'ok' ? `${per} · 요구 ${want} 맞음 ✓` : chosen.fit === 'free' ? `${per} · 요구 없음` : `${per} · 요구 ${want}보다 ${fmt(chosen.diffG)}g ${chosen.avgG < (l.size?.minG ?? 0) ? '작아요' : '커요'}`;
  }
  const nameFont = fitFontPx(title, textW, Math.min(56, Math.floor(boxSize / 1.45) + 8), 28);

  return (
    <>
      <PadTop title={`${tile.name}${chosen && !measuring ? ` · ${chosen.line.customer}` : ''}`} color={color} onBack={onBack} scaleConnected={scaleConnected} onHelp={onHelp} />
      <PadBody className="flex flex-col gap-6">
        <div className="flex flex-none gap-6" style={{ height: topH }}>
          <div className="flex w-[480px] flex-none flex-col justify-center gap-[14px] rounded-3xl border-[3px] border-slate-200 bg-white p-6">
            <div className="flex items-center justify-between gap-[10px]">
              <span className="text-[24px] text-slate-500">무게</span>
              <span
                className={`inline-flex items-center rounded-full px-4 pb-[calc(.25rem+.12em)] pt-1 text-[22px] font-bold ${manual ? 'bg-[#fef3c7] text-[#92400e]' : measuring ? 'bg-slate-100 text-slate-500' : 'bg-[#dcfce7] text-[#166534]'}`}
              >
                {manual ? '✎ 직접 입력' : measuring ? '재는 중…' : '✓ 안정됨'}
              </span>
            </div>
            <div className="whitespace-nowrap font-black leading-none tabular-nums" style={{ fontSize: weightFont }}>
              {weightText}
              <small className="ml-[10px] font-bold text-slate-700" style={{ fontSize: weightFont * 0.36 }}>g</small>
            </div>
            <div className="flex gap-3">
              <button
                type="button"
                onClick={onManual}
                className={`flex h-[56px] flex-1 items-center justify-center whitespace-nowrap rounded-xl border-[3px] bg-white pb-[.12em] text-[22px] font-bold leading-none ${manual ? 'border-[#003057] text-[#003057]' : 'border-slate-400 text-slate-700'}`}
              >
                {manual ? '무게 고치기' : '무게 직접 입력'}
              </button>
              {manual && (
                <button type="button" onClick={onCancelManual} className="flex h-[56px] flex-1 items-center justify-center whitespace-nowrap rounded-xl border-[3px] border-slate-400 bg-white pb-[.12em] text-[22px] font-bold leading-none text-slate-700">
                  입력 취소
                </button>
              )}
            </div>
          </div>
          <div
            className={`flex min-h-0 min-w-0 flex-1 flex-col gap-[14px] rounded-[26px] border-4 px-6 py-5 ${measuring ? 'border-slate-300 bg-slate-100' : warn ? 'border-[#f59e0b] bg-[#fffbeb]' : 'border-[#003057] bg-[#e8eef4]'}`}
          >
            <div className={`flex-none text-[24px] font-bold leading-tight ${measuring ? 'text-slate-500' : warn ? 'text-[#b45309]' : 'text-[#003057]'}`}>
              {measuring ? '무게를 재는 중이에요' : warn ? '⚠ 요구와 달라요 · 이 고객이 아니면 아래에서 바꾸세요' : manual ? '박스에 넣고 아래 담을게요를 눌러 주세요' : '박스에 넣고 저울에서 내리세요'}
            </div>
            <div className="flex min-h-0 flex-1 items-center gap-6">
              <div
                className={`flex flex-none flex-col items-center justify-center rounded-3xl text-white ${measuring ? 'bg-slate-400' : warn ? 'bg-[#b45309]' : 'bg-[#003057]'}`}
                style={{ width: boxSize, height: boxSize }}
              >
                <b className="font-black leading-none" style={{ fontSize: Math.round(boxSize * 0.6) }}>
                  {measuring ? '?' : chosen ? (boxNoOf(chosen.line, savesOf(records, chosen.line.itemId)) ?? '?') : '?'}
                </b>
                <span className="text-[26px]">{!measuring && chosen && boxNoOf(chosen.line, savesOf(records, chosen.line.itemId)) == null ? '박스 미정' : '번 박스'}</span>
              </div>
              <div className="flex min-w-0 flex-1 flex-col justify-center gap-[6px]">
                <div className={`font-black leading-[1.3] ${measuring ? 'text-slate-500' : ''}`} style={{ fontSize: measuring ? Math.min(nameFont, 44) : nameFont }}>
                  {title}
                </div>
                <div className={`leading-[1.3] ${measuring ? 'text-slate-500' : 'text-slate-700'}`} style={{ fontSize: fitFontPx(line1, textW, 28, 20) }}>
                  {line1}
                </div>
                {line2 && (
                  <div className={`leading-[1.3] font-bold ${chosen?.fit === 'ok' ? 'text-[#15803d]' : chosen?.fit === 'bad' ? 'text-[#b45309]' : 'text-slate-700'}`} style={{ fontSize: fitFontPx(line2, textW, 28, 20) }}>
                    {line2}
                  </div>
                )}
              </div>
            </div>
            <button
              type="button"
              disabled={measuring}
              onClick={onConfirm}
              className={`flex w-full flex-none items-center justify-center rounded-3xl border-[3px] pb-[.12em] font-black leading-none ${
                measuring ? 'border-slate-300 bg-slate-300 text-slate-500' : warn ? 'border-[#b45309] bg-white text-[#b45309]' : 'border-[#003057] bg-white text-[#003057]'
              }`}
              style={{ height: btnH, fontSize: btnH >= 100 ? 44 : 38 }}
            >
              담을게요
            </button>
          </div>
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-2">
          <div className="h-9 flex-none text-[24px] leading-[1.3] text-slate-500">
            다른 고객에게 저장 · {others.length}곳{finished.length > 0 && <span className="ml-2 text-[20px] text-slate-400">(끝난 {finished.length}곳은 회색)</span>}
          </div>
          <div className={measuring ? 'opacity-45' : ''} style={{ height: gridH }}>
            <CustomerGrid items={items} width={1284} height={gridH} onPick={measuring ? undefined : onPick} />
          </div>
        </div>
      </PadBody>
    </>
  );
}

// ───────── 5. 담았어요 (초록 전체 화면) ─────────
export function PlacedScreen({ tile, line, record, undoSeconds, onUndo }: {
  tile: ProductTile;
  line: WeighLine;
  record: WeighRecord;
  undoSeconds: number;
  onUndo: () => void;
}) {
  const need = needOf(line);
  const progress = need > 1 ? `${fmt(line.quantity / need)}미 · 박스 ${record.boxNo || '?'}/${need}` : `${fmt(line.quantity)}미`;
  const nameFont = fitFontPx(line.customer, 660, 100, 52);
  return (
    <div className="absolute inset-0 z-30 flex flex-col bg-[#16a34a] text-white">
      <style>{'@keyframes pad-undo-timer{from{transform:scaleX(1)}to{transform:scaleX(0)}}'}</style>
      <div className="flex h-[104px] flex-none items-center justify-center gap-5 bg-[#14532d] text-[50px] font-black leading-none">
        <span className="flex h-16 w-16 items-center justify-center rounded-full bg-[#4ade80] pb-[.1em] text-[42px] leading-none text-[#14532d]">✓</span>
        담았어요
        <small className="ml-2 text-[34px] font-bold text-[#bbf7d0]">{tile.name}</small>
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center gap-[60px] px-14">
        <div className="flex h-[380px] w-[380px] flex-none flex-col items-center justify-center rounded-[48px] bg-white text-[#14532d] shadow-[0_10px_0_rgba(0,0,0,.18)]">
          <b className="-mt-[10px] text-[250px] font-black leading-none">{record.boxNo || '?'}</b>
          <span className="-mt-[6px] text-[48px] font-black">{record.boxNo ? '번 박스' : '박스 미정'}</span>
        </div>
        <div className="flex min-w-0 max-w-[660px] flex-1 flex-col gap-[22px]">
          <div className="font-black leading-[1.3]" style={{ fontSize: nameFont }}>
            {line.customer}
          </div>
          <div className="flex flex-wrap items-stretch gap-[14px]">
            <span className="flex h-[84px] items-center rounded-[18px] bg-[#14532d] px-[26px] pb-[.08em] text-[38px] font-bold leading-none">{tile.name} {progress}</span>
            <span className="flex h-[84px] items-center rounded-[18px] bg-white px-[26px] pb-[.08em] text-[50px] font-black leading-none text-[#14532d]">{fmt(record.grams)}g</span>
          </div>
          <div className="self-start rounded-[14px] bg-[#fef3c7] px-5 py-2 text-[30px] font-bold leading-[1.3] text-[#92400e]">
            {record.manual && <div>✎ 직접 입력한 무게예요</div>}
            <div>시험 중이라 저장되지 않았어요</div>
          </div>
        </div>
      </div>
      <div className="flex h-[112px] flex-none items-center justify-center">
        <button type="button" onClick={onUndo} className="flex h-[76px] items-center justify-center rounded-[20px] bg-white px-16 text-[34px] font-bold leading-none text-[#14532d]">
          되돌리기
        </button>
      </div>
      <div
        className="absolute bottom-0 left-0 h-3 w-full origin-left bg-white/75"
        style={{ animation: `pad-undo-timer ${undoSeconds}s linear forwards` }}
      />
    </div>
  );
}

// ───────── 상품 끝 ─────────
export function DoneScreen({ tile, records, scaleConnected, onHome, onBack, onHelp }: {
  tile: ProductTile;
  records: WeighRecord[];
  scaleConnected: boolean;
  onHome: () => void;
  onBack: () => void;
  onHelp: () => void;
}) {
  const customers = new Set(tile.lines.filter((l) => isLineDone(l, records)).map((l) => l.dailyId)).size;
  return (
    <>
      <PadTop title={tile.name} color={productColor(tile.name)} onBack={onBack} scaleConnected={scaleConnected} onHelp={onHelp} />
      <PadBody className="flex flex-col items-center justify-center gap-5">
        <div className="text-[110px] leading-none text-[#16a34a]">✓</div>
        <div className="text-[72px] font-black leading-[1.1]">{tile.name} 끝!</div>
        <div className="text-[30px] text-slate-500">고객 {customers}곳 모두 담았어요</div>
        <div className="text-[26px] text-slate-600">주문이 더 들어오면 이 상품이 다시 열려요</div>
        <button type="button" onClick={onHome} className="mt-2 flex h-[104px] w-[560px] items-center justify-center rounded-3xl bg-[#003057] pb-[.12em] text-[44px] font-black leading-none text-white">
          다음 상품 고르기
        </button>
      </PadBody>
    </>
  );
}
