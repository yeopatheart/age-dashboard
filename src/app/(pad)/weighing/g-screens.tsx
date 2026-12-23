'use client';

import { estimateEm, fitFontPx } from '@/lib/weighing/fit-text';
import type { ProductTile, WeighLine, WeighMethod } from '@/lib/weighing/lines';
import { gGoalG, gPieces, gRangeText, gStatusOf, gTotalG, type GStatus, type WeighRecord } from '@/lib/weighing/session';
import { fmt, PadBody, PadTop, productColor } from './pad-ui';
import { CustomerGrid } from './customer-grid';
import { goalText, itemOf } from './customer-items';

// g 주문(무게로 받은 주문) 계량 화면: 한 마리씩 재는 상품과 바구니째 재는 상품이 같은 화면을 쓴다.
// 위: 무게 카드 + 지금 고객 카드 / 가운데: 담기·끝내기 버튼과 담은 칩 / 아래: 다른 고객.

const WEIGHT_W = 470;
const CARD_INNER_W = 1284 - 24 - WEIGHT_W - 8 - 36; // 고객 카드 안쪽 폭(테두리·여백을 뺀 값)
const TOP_H = 184;
const ACT_H = 80;
const CHIP_H = 56;
const AREA_W = 1284;
const METHOD_H = 56; // 재는 방식 버튼 줄
const GRID_H = 672 - TOP_H - ACT_H - CHIP_H - METHOD_H - 3 * 14 - 8;
const TAG = 'inline-flex h-[44px] flex-none items-center whitespace-nowrap rounded-full px-4 pb-[.12em] font-bold leading-none';
const GHOST = 'inline-flex h-[44px] flex-none items-center whitespace-nowrap rounded-xl border-[3px] bg-white px-3 pb-[.12em] text-[22px] font-bold leading-none';

const STATUS: Record<GStatus, { text: string; className: string }> = {
  none: { text: '아직 담은 것이 없어요', className: 'bg-slate-100 text-slate-600' },
  less: { text: '더 담아요', className: 'bg-[#dbeafe] text-[#1e40af]' },
  ok: { text: '✓ 주문에 맞아요', className: 'bg-[#dcfce7] text-[#166534]' },
  more: { text: '⚠ 주문보다 많아요', className: 'bg-[#fef3c7] text-[#92400e]' },
};

export const methodText = (method: WeighMethod): string => (method === 'piece' ? '한 마리씩' : '바구니째');

// 이 줄의 담은 기록을 칩 글자로: 한 마리씩 "512g" · 바구니째 "3,240g · 12마리".
const chipText = (r: WeighRecord): string => `${fmt(r.grams)}g${r.pieces ? ` · ${r.pieces}마리` : ''}`;

export function GramScreen({
  tile, line, method, records, leftovers, phase, weightG, manual, count, scaleConnected, zeroCheck, others, finished, canUndo, shortText,
  onSave, onFinish, onManual, onCancelManual, onCount, onPickLine, onUndo, onAllRecords, onShortage, onMethod, onBack, onHelp,
}: {
  tile: ProductTile;
  line: WeighLine; // 지금 담는 고객 줄
  method: WeighMethod;
  records: WeighRecord[];
  leftovers: WeighRecord[];
  phase: 'idle' | 'measuring' | 'rec';
  weightG: number;
  manual: boolean;
  count: number | null; // 바구니째: 이번 바구니의 마리 수(아직 안 적었으면 null)
  scaleConnected: boolean;
  zeroCheck: boolean;
  others: WeighLine[]; // 아직 안 끝난 다른 고객(마리 수로 주문한 고객도 함께)
  finished: WeighLine[];
  canUndo: boolean; // "방금 것 지우기"를 쓸 수 있는지
  onSave: () => void;
  onFinish: () => void;
  onManual: () => void;
  onCancelManual: () => void;
  onCount: () => void; // 마리 수 숫자 패드 열기
  onPickLine: (itemId: string) => void;
  onUndo: () => void;
  shortText: string; // "물량이 모자라요" · "못 준 고객 2곳"
  onShortage: () => void;
  onAllRecords: () => void; // 이 상품에 담은 기록 모두 보기
  onMethod: (method: WeighMethod) => void;
  onBack: () => void;
  onHelp: () => void;
}) {
  const color = productColor(tile.name);
  const basket = method === 'basket';
  const mine = records.filter((r) => r.itemId === line.itemId);
  const goal = gGoalG(line);
  const total = gTotalG(records, line.itemId);
  const pieces = gPieces(records, line.itemId);
  const status = gStatusOf(goal, total, mine.length);
  const hasFish = phase !== 'idle';
  const rec = phase === 'rec';
  const needCount = basket && count === null;

  const weightText = hasFish ? fmt(weightG) : '0';
  const weightFont = fitFontPx(`${weightText}g`, WEIGHT_W - 32 - 6 - 20, 80, 44);
  const nameFont = fitFontPx(line.customer, 560, 44, 30); // 한 줄에 안 들어가면 30px로 줄이고 두 줄까지 쓴다(말줄임 없음)
  const badge = Math.round(nameFont * 1.2);
  const plain = mine.length > 0 ? `담은 ${fmt(pieces)}마리 · 합계 ${fmt(total)}g` : STATUS.none.text;
  const plainFont = fitFontPx(plain, 420, 26, 18);
  const range = `${goalText(line)} · ${gRangeText(goal)}`;
  const rangeFont = fitFontPx(range, CARD_INNER_W - estimateEm(plain) * plainFont - 14 - 8, 24, 14); // 남는 폭에 맞춰 줄인다(말줄임 없음)
  const gaugeMax = goal * 1.3;
  const pct = (g: number): number => Math.min(100, Math.max(0, (g / gaugeMax) * 100));

  let mainText = '저울에 올려 주세요';
  if (zeroCheck) mainText = '영점을 맞춰 주세요';
  else if (hasFish && needCount) mainText = '마리 수를 적어 주세요';
  else if (hasFish && !rec) mainText = '무게를 재는 중…';
  else if (rec) mainText = basket ? '이 바구니 담을게요' : '이 마리 담을게요';
  const mainEnabled = rec && !zeroCheck && (!basket || count !== null);
  const onMain = needCount && hasFish ? onCount : onSave; // 마리 수를 안 적었으면 이 버튼이 숫자 패드를 연다

  const tileCount = records.filter((r) => tile.lines.some((l) => l.itemId === r.itemId)).length + leftovers.length;
  const shownMax = basket ? 3 : 5;
  const shown = mine.slice(-shownMax);
  const hidden = mine.length - shown.length;
  const longest = shown.reduce((m, r) => (chipText(r).length > m.length ? chipText(r) : m), '');
  const chipFont = fitFontPx(longest || '000g', Math.floor((AREA_W - 24 - 8 * 8 - 520) / Math.max(1, shown.length + (hidden > 0 ? 1 : 0))) - 28, 30, 18);

  const items = [...others, ...finished].map((l) => itemOf(l, records));

  return (
    <>
      <PadTop title={`${tile.name} · ${line.customer}`} color={color} back={{ label: '상품 고르기', onClick: onBack }} scaleConnected={scaleConnected} onHelp={onHelp} />
      <PadBody className="flex flex-col gap-[14px]">
        <div className="flex flex-none gap-6" style={{ height: TOP_H }}>
          <div className="flex flex-none flex-col justify-between rounded-3xl border-[3px] border-slate-200 bg-white p-4" style={{ width: WEIGHT_W }}>
            <div className="flex h-[44px] items-center gap-2">
              <span className="text-[24px] text-slate-500">{basket ? '바구니' : '한 마리'}</span>
              <span
                className={`${TAG} text-[22px] ${
                  !scaleConnected && !manual ? 'bg-[#fee2e2] text-[#991b1b]' : zeroCheck ? 'bg-[#fef3c7] text-[#92400e]' : manual ? 'bg-[#fef3c7] text-[#92400e]' : rec ? 'bg-[#dcfce7] text-[#166534]' : 'bg-slate-100 text-slate-500'
                }`}
              >
                {!scaleConnected && !manual ? '저울 끊김' : zeroCheck ? '영점 확인' : manual ? '✎ 직접 입력' : rec ? '✓ 안정됨' : hasFish ? '재는 중…' : '올려 주세요'}
              </span>
              <div className="flex-1" />
              <button type="button" onClick={onManual} className={`${GHOST} ${manual ? 'border-[#003057] text-[#003057]' : 'border-slate-400 text-slate-700'}`}>
                {manual ? '고치기' : '직접 입력'}
              </button>
              {manual && (
                <button type="button" onClick={onCancelManual} className={`${GHOST} border-slate-400 text-slate-700`}>
                  취소
                </button>
              )}
            </div>
            <div className="whitespace-nowrap font-black leading-none tabular-nums" style={{ fontSize: weightFont }}>
              {weightText}
              <small className="ml-[8px] font-bold text-slate-700" style={{ fontSize: weightFont * 0.36 }}>g</small>
            </div>
          </div>
          <div className={`flex min-h-0 min-w-0 flex-1 flex-col justify-between rounded-[26px] border-4 px-[18px] py-[12px] ${status === 'more' ? 'border-[#f59e0b] bg-[#fffbeb]' : 'border-[#003057] bg-[#e8eef4]'}`}>
            <div className="flex items-center gap-[14px]">
              <span className="flex flex-none items-center justify-center rounded-xl bg-[#003057] px-3 font-black leading-none text-white" style={{ height: badge, minWidth: badge, paddingBottom: Math.round(badge * 0.06) }}>
                <b style={{ fontSize: Math.round(badge * 0.62) }}>{line.boxes[0] ?? '?'}</b>
                <span className="text-[18px] font-bold">번</span>
              </span>
              <span className="min-w-0 flex-1 break-keep font-black leading-[1.2]" style={{ fontSize: nameFont }}>
                {line.customer}
              </span>
              <span className={`${TAG} text-[24px] ${STATUS[status].className}`}>{STATUS[status].text}</span>
            </div>
            <div className="flex items-center gap-[14px]">
              <span className="flex-none whitespace-nowrap font-bold leading-none text-[#0f172a]" style={{ fontSize: plainFont }}>
                {plain}
              </span>
              <span className="min-w-0 flex-1 whitespace-nowrap text-right leading-[1.35] text-slate-600" style={{ fontSize: rangeFont }}>
                {range}
              </span>
            </div>
            <div className="relative h-[16px] overflow-hidden rounded-lg bg-slate-300">
              <div className="absolute inset-y-0 bg-[#86efac]" style={{ left: `${pct(goal * (1 - 0.1))}%`, width: `${pct(goal * 0.2)}%` }} />
              <div className="absolute inset-y-0 left-0 bg-[#003057]" style={{ width: `${pct(total)}%`, opacity: 0.85 }} />
            </div>
          </div>
        </div>

        <div className="flex flex-none gap-4" style={{ height: ACT_H }}>
          <button
            type="button"
            disabled={needCount && hasFish ? false : !mainEnabled}
            onClick={onMain}
            className={`flex min-w-0 flex-1 items-center justify-center rounded-3xl pb-[.12em] font-black leading-none ${mainEnabled || (needCount && hasFish) ? 'bg-[#16a34a] text-white' : 'bg-slate-300 text-slate-500'}`}
            style={{ fontSize: fitFontPx(mainText, 460, 40, 24) }}
          >
            {mainText}
          </button>
          {basket && (
            <button
              type="button"
              onClick={onCount}
              className={`flex w-[300px] flex-none items-center justify-center gap-2 rounded-3xl border-[3px] pb-[.12em] text-[28px] font-bold leading-none ${needCount ? 'border-[#f59e0b] bg-[#fef3c7] text-[#78350f]' : 'border-[#003057] bg-white text-[#003057]'}`}
            >
              {needCount ? '마리 수 적기' : <>마리 수 <b className="text-[34px] font-black">{count}</b>마리</>}
            </button>
          )}
          <button
            type="button"
            disabled={mine.length === 0}
            onClick={onFinish}
            className={`flex w-[340px] flex-none items-center justify-center rounded-3xl border-[3px] pb-[.12em] text-[32px] font-bold leading-none ${mine.length === 0 ? 'border-slate-300 bg-slate-100 text-slate-400' : status === 'ok' ? 'border-[#16a34a] bg-white text-[#166534]' : 'border-[#f59e0b] bg-[#fffbeb] text-[#92400e]'}`}
          >
            이 고객 끝났어요
          </button>
        </div>

        <div className="flex flex-none items-stretch gap-2" style={{ height: CHIP_H }}>
          {mine.length === 0 ? (
            <div className="flex flex-1 items-center rounded-2xl bg-slate-100 px-5 text-[24px] text-slate-500">{basket ? '바구니째 올려서 재요' : '한 마리씩 올려서 재요'} · 담으면 여기에 쌓여요</div>
          ) : (
            <div className="flex min-w-0 flex-1 items-stretch gap-2">
              {hidden > 0 && <span className="flex flex-none items-center rounded-2xl bg-slate-200 px-4 text-[22px] font-bold text-slate-600">앞 {hidden}{basket ? '건' : '마리'}</span>}
              {shown.map((r) => (
                <span key={r.id} className="flex min-w-0 flex-1 items-center justify-center whitespace-nowrap rounded-2xl border-[3px] border-[#003057] bg-white pb-[.1em] font-black leading-none tabular-nums text-[#003057]" style={{ fontSize: chipFont }}>
                  {chipText(r)}
                </span>
              ))}
            </div>
          )}
          <button
            type="button"
            disabled={tileCount === 0}
            onClick={onAllRecords}
            className={`flex w-[220px] flex-none items-center justify-center rounded-2xl border-[3px] pb-[.12em] text-[26px] font-bold leading-none ${tileCount === 0 ? 'border-slate-200 bg-slate-100 text-slate-400' : 'border-[#003057] bg-[#003057] text-white'}`}
          >
            담은 기록 {tileCount}건
          </button>
          <button type="button" disabled={!canUndo} onClick={onUndo} className={`flex w-[240px] flex-none items-center justify-center rounded-2xl border-[3px] pb-[.12em] text-[26px] font-bold leading-none ${canUndo ? 'border-slate-400 bg-white text-slate-700' : 'border-slate-200 bg-slate-100 text-slate-400'}`}>
            ↶ 방금 것 지우기
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-2">
          <div className="flex flex-none items-center justify-between text-[24px] text-slate-600" style={{ height: METHOD_H }}>
            <span>다른 고객 · {others.length}곳</span>
            <button type="button" onClick={onShortage} className="ml-6 mr-auto flex h-[56px] items-center whitespace-nowrap rounded-2xl border-[3px] border-[#f59e0b] bg-[#fffbeb] px-6 pb-[.1em] text-[24px] font-bold leading-none text-[#92400e]">
              {shortText}
            </button>
            <MethodSwitch method={method} onChange={onMethod} />
          </div>
          <CustomerGrid items={items} width={AREA_W} height={GRID_H} minRows={3} onPick={onPickLine} />
        </div>
      </PadBody>
    </>
  );
}

// 재는 방식 두 버튼. 언제든 눌러 바꾼다: 앞에 담은 기록은 그대로 두고 다음 생선부터 새 방식으로 잰다.
function MethodSwitch({ method, onChange }: { method: WeighMethod; onChange: (method: WeighMethod) => void }) {
  return (
    <div role="group" aria-label="재는 방식" className="flex items-center gap-3">
      <span className="text-[24px] font-bold text-slate-700">재는 방식</span>
      <div className="flex h-[56px] rounded-2xl border-[3px] border-[#003057] bg-white p-[3px]">
        {(['piece', 'basket'] as const).map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={method === m}
            onClick={() => method !== m && onChange(m)}
            className={`flex items-center justify-center whitespace-nowrap rounded-xl px-6 pb-[.1em] text-[26px] font-black leading-none ${method === m ? 'bg-[#003057] text-white' : 'text-[#003057]'}`}
          >
            {method === m ? '✓ ' : ''}
            {methodText(m)}
          </button>
        ))}
      </div>
    </div>
  );
}

// 무게 주문이 있는 상품을 처음 열 때 재는 방식을 한 번 묻는다. 정하면 다음부터 바로 열리고, 재는 화면의 [재는 방식] 버튼으로 언제든 바꾼다.
export function MethodSheet({ productName, onChoose, onClose }: { productName: string; onChoose: (method: WeighMethod) => void; onClose: () => void }) {
  const options: { method: WeighMethod; title: string; text: string }[] = [
    { method: 'piece', title: '한 마리씩', text: '큰 생선 · 한 마리를 올릴 때마다 무게를 담고, 마리마다 라벨이 나와요' },
    { method: 'basket', title: '바구니째', text: '작은 생선 · 바구니째 한 번에 재고 마리 수를 적어요. 라벨은 안 나와요' },
  ];
  return (
    <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/55">
      <div className="flex w-[1040px] flex-col gap-6 rounded-[28px] bg-white p-8">
        <div className="text-[40px] font-black leading-tight text-[#003057]">{productName} · 어떻게 재요?</div>
        <div className="text-[24px] text-slate-600">한 번 정하면 다음부터 그대로 열려요. 재는 화면의 [재는 방식] 버튼으로 언제든 바꿀 수 있어요.</div>
        <div className="flex gap-5">
          {options.map((o) => (
            <button
              key={o.method}
              type="button"
              onClick={() => onChoose(o.method)}
              className={`flex flex-1 flex-col items-start gap-3 rounded-3xl border-4 p-6 text-left border-slate-300 bg-white`}
            >
              <span className="text-[48px] font-black leading-none text-[#1a1a2e]">{o.title}</span>
              <span className="text-[26px] leading-snug text-slate-700">{o.text}</span>
            </button>
          ))}
        </div>
        <button type="button" onClick={onClose} className="flex h-[72px] items-center justify-center self-end rounded-2xl border-[3px] border-slate-400 bg-white px-12 pb-[.12em] text-[30px] font-bold leading-none text-slate-700">
          닫기
        </button>
      </div>
    </div>
  );
}
