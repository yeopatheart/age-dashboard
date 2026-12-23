'use client';

import { estimateEm, fitFontPx } from '@/lib/weighing/fit-text';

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

export function CustomerGrid({ items, width, height, minRows = 4, onPick }: { items: CustomerItem[]; width: number; height: number; minRows?: number; onPick?: (key: string) => void }) {
  const n = Math.max(1, items.length);
  const cols = Math.min(6, Math.max(4, Math.ceil(n / 4)));
  const rows = Math.ceil(n / cols);
  const slots = Math.max(rows, minRows); // minRows줄까지는 칸 크기가 같고, 그보다 많으면 줄이 늘어 칸이 낮아진다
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
