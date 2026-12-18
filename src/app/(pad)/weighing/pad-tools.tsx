'use client';

import { useState } from 'react';

interface Props {
  scaleConnected: boolean;
  hasTile: boolean; // 상품을 골랐는지(생선 올리기 버튼이 쓸 수 있는지)
  undoSeconds: number;
  onUndoSeconds: (seconds: number) => void;
  onPut: (kind: 'good' | 'bad') => void;
  onZero: () => void;
  onTakeOff: () => void;
  onToggleScale: () => void;
  onReset: () => void;
}

// 시험 도구: 저울이 없을 때 가짜 무게를 올리고 내려 본다. 패드 화면(기준 화면) 바깥에 떠 있어서 화면 배치에 끼어들지 않는다.
export function PadTools(props: Props) {
  const [open, setOpen] = useState(false);
  const btn = 'rounded-lg border border-slate-400 bg-white px-3 py-2 text-[14px] text-slate-800 disabled:opacity-40';
  return (
    <div className="fixed bottom-2 right-2 z-50 flex flex-col items-end gap-2 text-slate-900">
      {open && (
        <div className="flex max-w-[560px] flex-wrap items-center gap-2 rounded-xl border-2 border-[#003057] bg-white/95 p-3 shadow-lg">
          <b className="w-full text-[14px]">시험 도구 (실제 저울이 아니에요)</b>
          <button type="button" className={btn} disabled={!props.hasTile} onClick={() => props.onPut('good')}>요구에 맞는 생선 올리기</button>
          <button type="button" className={btn} disabled={!props.hasTile} onClick={() => props.onPut('bad')}>요구에 안 맞는 생선 올리기</button>
          <button type="button" className={btn} onClick={props.onZero}>영점 안 맞음 (12g)</button>
          <button type="button" className={btn} onClick={props.onTakeOff}>저울에서 내리기</button>
          <button type="button" className={btn} onClick={props.onToggleScale}>{props.scaleConnected ? '저울 끊기' : '저울 다시 연결'}</button>
          <button type="button" className={btn} onClick={props.onReset}>시험 데이터 처음부터</button>
          <a href="/weighing/device-test" className={btn}>프린터 시험 페이지</a>
          <label className="flex items-center gap-2 text-[14px]">
            되돌리기 시간
            <input
              type="number"
              min={1}
              max={30}
              value={props.undoSeconds}
              onChange={(e) => props.onUndoSeconds(Math.min(30, Math.max(1, Number(e.target.value) || 10)))}
              className="w-16 rounded-md border border-slate-400 px-2 py-1"
            />
            초
          </label>
        </div>
      )}
      <button type="button" onClick={() => setOpen((v) => !v)} className="rounded-lg border border-slate-500 bg-white/85 px-3 py-1 text-[12px]">
        시험 도구
      </button>
    </div>
  );
}
