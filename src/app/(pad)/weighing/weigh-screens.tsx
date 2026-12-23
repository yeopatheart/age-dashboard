'use client';

import { estimateEm, fitFontPx } from '@/lib/weighing/fit-text';
import type { ProductTile, WeighLine } from '@/lib/weighing/lines';
import { boxNoOf, customersLeft, isLineDone, leftOf, needOf, sizeText, type Fit, type RankedLine, type WeighRecord } from '@/lib/weighing/session';
import { serialScale, useSerialScale, type SerialScaleSnapshot } from '@/lib/weighing/use-serial-scale';
import { fmt, PadBody, PadTop, productColor } from './pad-ui';
import { RecordsPanel } from './records-panel';

const unitText = (tile: ProductTile): string => (tile.unit === 'kg' ? 'g' : '미');

// ───────── 고객 칸 목록(스크롤 없이 한 화면, 4줄 기준. 박스 번호 크기는 모든 칸이 같다) ─────────
export interface CustomerItem {
  key: string;
  name: string;
  box: number | null;
  done: boolean;
  qty: string; // "21미"
  req: string; // "요구 280~350g ✓" · "요구 없음" · "끝"
  tone: 'ok' | 'bad' | 'free' | 'done'; // 요구 글자 색: 맞음 초록 · 안 맞음 주황 · 없음 회색
}

const TONE: Record<CustomerItem['tone'], string> = { ok: 'text-[#15803d]', bad: 'text-[#b45309]', free: 'text-slate-500', done: 'text-slate-500' };
const GRID_GAP = 10;

export function CustomerGrid({ items, width, height, onPick }: { items: CustomerItem[]; width: number; height: number; onPick?: (key: string) => void }) {
  const n = Math.max(1, items.length);
  const cols = Math.min(6, Math.max(4, Math.ceil(n / 4)));
  const rows = Math.ceil(n / cols);
  const slots = Math.max(rows, 4); // 4줄까지는 칸 크기가 같고, 그보다 많으면 줄이 늘어 칸이 낮아진다
  const cellH = Math.floor((height - (slots - 1) * GRID_GAP) / slots);
  const cellW = Math.floor((width - (cols - 1) * GRID_GAP) / cols);
  const mode: 'three' | 'two' | 'one' = cellH >= 92 ? 'three' : cellH >= 60 ? 'two' : 'one'; // 세 줄(이름·수량·요구) → 두 줄 → 한 줄
  const badge = mode === 'three' ? 48 : mode === 'two' ? 38 : 30;
  const padX = 10;
  const padY = mode === 'three' ? 5 : mode === 'two' ? 4 : 3;
  const textW = cellW - 4 - 2 * padX - badge - 10;
  return (
    <div className="grid content-start" style={{ gap: GRID_GAP, gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gridAutoRows: cellH }}>
      {items.map((item) => {
        // 이름이 한 줄에 최소 크기로도 안 들어가는 긴 이름은 두 줄까지 쓴다(말줄임 없이 끝까지 보인다).
        const minName = mode === 'three' ? 18 : mode === 'two' ? 16 : 14;
        const canWrap = mode === 'three' || (mode === 'two' && cellH >= 74);
        const wrap = canWrap && estimateEm(item.name) * minName > textW * 0.9;
        const nameMax = mode === 'three' ? 24 : mode === 'two' ? 22 : 18;
        const nameFont = wrap ? fitFontPx(item.name, textW * 2 * 0.85, mode === 'three' ? 20 : 17, 14) : fitFontPx(item.name, textW * 0.9, nameMax, minName);
        const qtyFont = wrap ? 15 : mode === 'three' ? 19 : 16;
        const reqFont = wrap ? 15 : fitFontPx(item.req, textW, mode === 'three' ? 17 : 15, 12);
        const subFont = fitFontPx(`${item.qty} · ${item.req}`, textW, 17, 12);
        const body = (
          <>
            <span
              className="flex flex-none items-center justify-center rounded-xl bg-slate-600 font-black leading-none text-white"
              style={{ width: badge, height: badge, fontSize: Math.round(badge * 0.58), paddingBottom: Math.round(badge * 0.05) }}
            >
              {item.box ?? '?'}
            </span>
            <span className="min-w-0 flex-1 text-left">
              <span className="block font-bold leading-[1.2]" style={{ fontSize: nameFont }}>
                {item.name}
              </span>
              {mode === 'three' && (
                <>
                  <span className="block leading-[1.25] text-slate-600" style={{ fontSize: qtyFont }}>
                    {item.qty}
                  </span>
                  <span className={`block font-bold leading-[1.25] ${TONE[item.tone]}`} style={{ fontSize: reqFont }}>
                    {item.req}
                  </span>
                </>
              )}
              {mode === 'two' && (
                <span className="block leading-[1.25]" style={{ fontSize: subFont }}>
                  <span className="text-slate-600">{item.qty}</span>
                  <span className="text-slate-400"> · </span>
                  <span className={`font-bold ${TONE[item.tone]}`}>{item.req}</span>
                </span>
              )}
              {mode === 'one' && (
                <span className="block leading-[1.2] text-slate-500" style={{ fontSize: Math.max(12, nameFont - 2) }}>
                  {item.qty}
                </span>
              )}
            </span>
          </>
        );
        const cls = `flex h-full min-h-0 min-w-0 items-center overflow-hidden rounded-2xl border-2 text-[#1a1a2e] ${item.done ? 'border-slate-300 bg-slate-100 opacity-55' : 'border-slate-300 bg-white'}`;
        const style = { gap: 10, padding: `${padY}px ${padX}px` };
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
  const mark = fit === 'ok' ? ' ✓' : fit === 'bad' ? ' ⚠' : '';
  return {
    key: line.itemId,
    name: line.customer,
    box: boxNoOf(line, records),
    done,
    qty: `${fmt(line.quantity)}미`,
    req: done ? '끝' : `${sizeText(line.size)}${mark}`,
    tone: done ? 'done' : (fit ?? 'free'),
  };
}

// ───────── 2. 저울 대기 ─────────
// 저울이 안 이어졌을 때 무엇을 하면 되는지 한 문장으로.
function scaleHelp({ status, message }: SerialScaleSnapshot): string {
  if (status === 'unsupported') return '이 기기에서는 저울을 못 써요. 무게를 직접 입력해 주세요';
  if (status === 'silent') return '저울이 켜져 있는지, 선이 꽂혀 있는지 봐 주세요';
  if (status === 'connecting') return '저울에 연결하는 중이에요';
  return message || '[저울 연결하기]를 눌러 저울을 골라 주세요';
}

export function WaitScreen({ tile, records, scaleConnected, weightG, zeroCheck, onManual, onDelete, onAllRecords, onBack, onHelp }: {
  tile: ProductTile;
  records: WeighRecord[];
  scaleConnected: boolean;
  weightG: number;
  zeroCheck: boolean; // 영점 확인이 필요한 가벼운 무게
  onManual: () => void; // 저울을 못 쓸 때 무게를 손으로 입력
  onDelete: (id: string) => void; // 담은 기록의 X
  onAllRecords: () => void;
  onBack: () => void;
  onHelp: () => void;
}) {
  const serial = useSerialScale();
  const color = productColor(tile.name);
  const left = leftOf(tile, records);
  const customers = customersLeft(tile, records);
  return (
    <>
      <PadTop title={tile.name} color={color} onBack={onBack} scaleConnected={scaleConnected} onHelp={onHelp} />
      <PadBody className="flex items-stretch gap-6">
        <div className="flex min-w-0 flex-1 flex-col items-center justify-center gap-6">
          <div className="flex items-center gap-3 rounded-full border-[3px] bg-white px-6 pb-[calc(.5rem+.12em)] pt-2 text-[30px] font-bold" style={{ borderColor: color }}>
            <i className="h-4 w-4 rounded-full" style={{ background: color }} />
            {tile.name}
          </div>
          {!scaleConnected ? (
            <>
              <div className="text-[64px] font-black leading-[1.1] text-[#991b1b]">저울이 연결되지 않았어요</div>
              <div className="rounded-2xl bg-[#fee2e2] px-8 py-4 text-center text-[28px] font-bold leading-snug text-[#991b1b]">{scaleHelp(serial)}</div>
              <div className="flex gap-4">
                {(serial.status === 'idle' || serial.status === 'silent') && (
                  <button
                    type="button"
                    onClick={() => void serialScale.connect()}
                    className="flex h-[96px] items-center justify-center whitespace-nowrap rounded-3xl bg-[#003057] px-10 pb-[.12em] text-[34px] font-black leading-none text-white"
                  >
                    저울 연결하기
                  </button>
                )}
                <button
                  type="button"
                  onClick={onManual}
                  className="flex h-[96px] items-center justify-center whitespace-nowrap rounded-3xl bg-[#f59e0b] px-10 pb-[.12em] text-[34px] font-black leading-none text-[#1a1a2e]"
                >
                  무게 직접 입력
                </button>
              </div>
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
        <RecordsPanel tile={tile} records={records} onDelete={onDelete} onAll={onAllRecords} />
      </PadBody>
    </>
  );
}

// ───────── 3·4. 재는 중 → 넣을 곳 추천 ─────────
const TOP_H = 176; // 위쪽(무게·선택된 고객) 카드 높이
const WEIGHT_W = 470;
const BODY_H = 672; // 머리줄(72)과 위아래 여백(28×2)을 뺀 높이
const GRID_H = BODY_H - TOP_H - 14 - 34 - 6;
const REC_W = 1284 - 24 - WEIGHT_W;
const REC_INNER_W = REC_W - 8 - 36; // 테두리·안쪽 여백을 뺀 폭
const BTN_W = 230;

const CHIP = 'inline-flex h-[44px] flex-none items-center whitespace-nowrap rounded-full px-4 pb-[.12em] font-bold leading-none';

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
  const warn = !measuring && chosen?.fit === 'bad';
  const items: CustomerItem[] = [
    ...others.map((r) => lineItem(r.line, records, measuring ? null : r.fit)),
    ...finished.map((l) => lineItem(l, records, null)),
  ];

  const weightText = fmt(weightG);
  const weightFont = fitFontPx(`${weightText}g`, WEIGHT_W - 32 - 6 - 20, 88, 48);

  // 선택된 고객 카드: 번호 · 고객명 · 담을게요 한 줄, 상품·수량과 요구를 다음 줄에 나란히
  const line = !measuring && chosen ? chosen.line : null;
  const boxNo = line ? boxNoOf(line, records) : null;
  const need = line ? needOf(line) : 1;
  const title = line ? line.customer : '무게를 재는 중…';
  const nameFont = fitFontPx(title, REC_INNER_W - 14 - 14 - BTN_W - 110, 46, 26);
  const badgeSz = Math.round(nameFont * 1.2); // 번호 칸 높이 = 고객명 글자 한 줄 높이

  const prodText = line ? `${tile.name} ${fmt(line.quantity)}미` : tile.name;
  const boxText = line && need > 1 && boxNo != null ? `박스 ${line.boxes.indexOf(boxNo) + 1}/${need}` : '';
  let reqText = '안정되면 알려 드려요';
  if (chosen && line) {
    const per = `마리당 평균 ${fmt(chosen.avgG)}g`;
    const spec = sizeText(line.size);
    if (chosen.fit === 'ok') reqText = `${per} · ${spec} 맞음 ✓`;
    else if (chosen.fit === 'free') reqText = `${per} · ${spec}`;
    else reqText = `⚠ ${per} · ${spec}보다 ${fmt(chosen.diffG)}g ${chosen.avgG < (line.size?.minG ?? 0) ? '작아요' : '커요'}`;
  }
  const prodFont = fitFontPx(prodText, REC_INNER_W * 0.4, 24, 16);
  const used = estimateEm(prodText) * prodFont + 32 + 10 + (boxText ? estimateEm(boxText) * 22 + 32 + 10 : 0) + (line && boxNo == null ? 120 : 0);
  const reqFont = fitFontPx(reqText, REC_INNER_W - used - 32, 24, 15);
  const reqChip = measuring || !chosen ? 'bg-slate-200 text-slate-600' : chosen.fit === 'ok' ? 'bg-[#dcfce7] text-[#166534]' : chosen.fit === 'bad' ? 'bg-[#fef3c7] text-[#92400e]' : 'bg-slate-100 text-slate-700';

  return (
    <>
      <PadTop title={`${tile.name}${line ? ` · ${line.customer}` : ''}`} color={color} onBack={onBack} scaleConnected={scaleConnected} onHelp={onHelp} />
      <PadBody className="flex flex-col gap-[14px]">
        <div className="flex flex-none gap-6" style={{ height: TOP_H }}>
          <div className="flex flex-none flex-col justify-between rounded-3xl border-[3px] border-slate-200 bg-white p-4" style={{ width: WEIGHT_W }}>
            <div className="flex h-[44px] items-center gap-2">
              <span className="text-[24px] text-slate-500">무게</span>
              <span className={`${CHIP} text-[22px] ${manual ? 'bg-[#fef3c7] text-[#92400e]' : measuring ? 'bg-slate-100 text-slate-500' : 'bg-[#dcfce7] text-[#166534]'}`}>
                {manual ? '✎ 직접 입력' : measuring ? '재는 중…' : '✓ 안정됨'}
              </span>
              <div className="flex-1" />
              <button
                type="button"
                onClick={onManual}
                className={`inline-flex h-[44px] flex-none items-center whitespace-nowrap rounded-xl border-[3px] bg-white px-3 pb-[.12em] text-[22px] font-bold leading-none ${manual ? 'border-[#003057] text-[#003057]' : 'border-slate-400 text-slate-700'}`}
              >
                {manual ? '고치기' : '직접 입력'}
              </button>
              {manual && (
                <button type="button" onClick={onCancelManual} className="inline-flex h-[44px] flex-none items-center whitespace-nowrap rounded-xl border-[3px] border-slate-400 bg-white px-3 pb-[.12em] text-[22px] font-bold leading-none text-slate-700">
                  취소
                </button>
              )}
            </div>
            <div className="whitespace-nowrap font-black leading-none tabular-nums" style={{ fontSize: weightFont }}>
              {weightText}
              <small className="ml-[8px] font-bold text-slate-700" style={{ fontSize: weightFont * 0.36 }}>g</small>
            </div>
          </div>
          <div
            className={`flex min-h-0 min-w-0 flex-1 flex-col justify-between rounded-[26px] border-4 px-[18px] py-[14px] ${measuring ? 'border-slate-300 bg-slate-100' : warn ? 'border-[#f59e0b] bg-[#fffbeb]' : 'border-[#003057] bg-[#e8eef4]'}`}
          >
            <div className="flex items-center gap-[14px]">
              <span
                className={`flex flex-none items-center justify-center gap-[2px] rounded-xl px-3 font-black leading-none text-white ${measuring ? 'bg-slate-400' : warn ? 'bg-[#b45309]' : 'bg-[#003057]'}`}
                style={{ height: badgeSz, minWidth: badgeSz, paddingBottom: Math.round(badgeSz * 0.06) }}
              >
                <b style={{ fontSize: Math.round(badgeSz * 0.62) }}>{measuring ? '?' : (boxNo ?? '?')}</b>
                {!measuring && boxNo != null && <span style={{ fontSize: Math.round(badgeSz * 0.34) }}>번</span>}
              </span>
              <div className={`min-w-0 flex-1 font-black leading-[1.2] ${measuring ? 'text-slate-500' : ''}`} style={{ fontSize: nameFont }}>
                {title}
              </div>
              <button
                type="button"
                disabled={measuring}
                onClick={onConfirm}
                className={`flex flex-none items-center justify-center rounded-2xl border-[3px] pb-[.09em] text-[34px] font-black leading-none ${
                  measuring ? 'border-slate-300 bg-slate-300 text-slate-500' : warn ? 'border-[#b45309] bg-white text-[#b45309]' : 'border-[#003057] bg-white text-[#003057]'
                }`}
                style={{ width: BTN_W, height: 72 }}
              >
                담을게요
              </button>
            </div>
            <div className="flex items-center gap-[10px]">
              <span className={`${CHIP} bg-[#003057] text-white`} style={{ fontSize: prodFont }}>
                {prodText}
              </span>
              {boxText && <span className={`${CHIP} border-2 border-slate-400 bg-white text-[22px] text-slate-700`}>{boxText}</span>}
              {line && boxNo == null && <span className={`${CHIP} border-2 border-slate-400 bg-white text-[22px] text-slate-700`}>박스 미정</span>}
              <span className={`${CHIP} ${reqChip}`} style={{ fontSize: reqFont }}>
                {reqText}
              </span>
            </div>
          </div>
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-[6px]">
          <div className="h-[34px] flex-none text-[22px] leading-[1.5] text-slate-500">
            다른 고객에게 저장 · {others.length}곳 · 왼쪽 숫자는 박스 번호{finished.length > 0 && <span className="ml-2 text-[20px] text-slate-400">(끝난 {finished.length}곳은 회색)</span>}
          </div>
          <div className={measuring ? 'opacity-45' : ''} style={{ height: GRID_H }}>
            <CustomerGrid items={items} width={1284} height={GRID_H} onPick={measuring ? undefined : onPick} />
          </div>
        </div>
      </PadBody>
    </>
  );
}

// ───────── 5. 담았어요 (초록 전체 화면) ─────────
// 저장 상태: practice 시험 무게라 저장 안 함 · saving 보내는 중 · saved 저장됨 · failed 저장 못 함(다시 저장 가능)
export type SaveState = 'practice' | 'saving' | 'saved' | 'failed';

const SAVE_NOTICE: Record<SaveState, { text: string; className: string }> = {
  practice: { text: '시험 무게라 저장되지 않았어요', className: 'bg-[#fef3c7] text-[#92400e]' },
  saving: { text: '저장하는 중이에요…', className: 'bg-[#fef3c7] text-[#92400e]' },
  saved: { text: '✓ 저장됐어요', className: 'bg-white/20 text-white' },
  failed: { text: '저장 안 됨 · 화면 아래에서 다시 저장해 주세요', className: 'bg-[#fee2e2] text-[#991b1b]' },
};

// 담았어요 화면의 라벨 한 줄: 나왔으면 초록, 기다리는 중이면 노랑, 못 나왔으면 빨강
export interface LabelLine {
  text: string;
  tone: 'ok' | 'wait' | 'bad';
}
const LABEL_TONE: Record<LabelLine['tone'], string> = {
  ok: 'bg-white/20 text-white',
  wait: 'bg-[#fef3c7] text-[#92400e]',
  bad: 'bg-[#fee2e2] text-[#991b1b]',
};

export function PlacedScreen({ tile, line, record, saveState, labelLine, undoSeconds, onUndo }: {
  tile: ProductTile;
  line: WeighLine;
  record: WeighRecord;
  saveState: SaveState;
  labelLine: LabelLine | null;
  undoSeconds: number;
  onUndo: () => void;
}) {
  const notice = SAVE_NOTICE[saveState];
  const need = needOf(line);
  const progress = need > 1 ? `${fmt(line.quantity / need)}미 · 박스 ${line.boxes.indexOf(record.boxNo) + 1 || '?'}/${need}` : `${fmt(line.quantity)}미`;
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
          <div className={`self-start rounded-[14px] px-5 py-2 text-[30px] font-bold leading-[1.3] ${notice.className}`}>
            {record.manual && <div>✎ 직접 입력한 무게예요</div>}
            <div>{notice.text}</div>
          </div>
          {labelLine && <div className={`self-start rounded-[14px] px-5 py-2 text-[30px] font-bold leading-[1.3] ${LABEL_TONE[labelLine.tone]}`}>{labelLine.text}</div>}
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
export function DoneScreen({ tile, records, scaleConnected, onDelete, onAllRecords, onHome, onBack, onHelp }: {
  tile: ProductTile;
  records: WeighRecord[];
  scaleConnected: boolean;
  onDelete: (id: string) => void;
  onAllRecords: () => void;
  onHome: () => void;
  onBack: () => void;
  onHelp: () => void;
}) {
  const customers = new Set(tile.lines.filter((l) => isLineDone(l, records)).map((l) => l.dailyId)).size;
  return (
    <>
      <PadTop title={tile.name} color={productColor(tile.name)} onBack={onBack} scaleConnected={scaleConnected} onHelp={onHelp} />
      <PadBody className="flex items-stretch gap-6">
        <div className="flex min-w-0 flex-1 flex-col items-center justify-center gap-5">
          <div className="text-[110px] leading-none text-[#16a34a]">✓</div>
          <div className="whitespace-nowrap font-black leading-[1.1]" style={{ fontSize: fitFontPx(`${tile.name} 끝!`, 740, 72, 36) }}>{tile.name} 끝!</div>
          <div className="text-[30px] text-slate-500">고객 {customers}곳 모두 담았어요</div>
          <div className="text-[26px] text-slate-600">주문이 더 들어오면 이 상품이 다시 열려요</div>
          <button type="button" onClick={onHome} className="mt-2 flex h-[104px] w-[560px] items-center justify-center rounded-3xl bg-[#003057] pb-[.12em] text-[44px] font-black leading-none text-white">
            다음 상품 고르기
          </button>
        </div>
        <RecordsPanel tile={tile} records={records} onDelete={onDelete} onAll={onAllRecords} />
      </PadBody>
    </>
  );
}
