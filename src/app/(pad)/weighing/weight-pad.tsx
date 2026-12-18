'use client';

import { useState } from 'react';
import { fitFontPx } from '@/lib/weighing/fit-text';
import { gramsOf, isEnterable, looksTooLight, MIN_WEIGHT_G, pressKey, type PadKey } from '@/lib/weighing/weight-input';
import { fmt } from './pad-ui';

interface Props {
  productName: string;
  onConfirm: (grams: number) => void;
  onClose: () => void;
}

const KEYS: PadKey[] = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'clear', '0', 'back'];
const KEY_LABEL: Partial<Record<PadKey, string>> = { clear: '모두 지움', back: '←' };

// 저울을 못 쓸 때 무게를 손으로 넣는 숫자 패드(g 단위). 열릴 때마다 비어 있는 채로 시작한다.
export function WeightPad({ productName, onConfirm, onClose }: Props) {
  const [value, setValue] = useState('');
  const grams = gramsOf(value);
  const ok = isEnterable(value);
  const light = looksTooLight(value);
  const shown = value === '' ? '0' : fmt(grams);
  const font = fitFontPx(`${shown}g`, 400, 104, 60);

  return (
    <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/55">
      <div className="flex w-[1040px] gap-8 rounded-[28px] bg-white p-8">
        <div className="flex w-[420px] flex-none flex-col gap-4">
          <div className="text-[38px] font-black leading-tight text-[#003057]">무게를 입력하세요</div>
          <div className="text-[24px] leading-snug text-slate-600">
            {productName} · 저울을 쓸 수 없을 때만 써요. 입력한 무게는 &quot;직접 입력&quot;으로 표시돼요.
          </div>
          <div className="flex h-[150px] items-center justify-end rounded-3xl border-[3px] border-[#003057] bg-[#f5f7fa] px-6">
            <span className={`whitespace-nowrap font-black leading-none tabular-nums ${ok ? 'text-[#1a1a2e]' : 'text-slate-400'}`} style={{ fontSize: font }}>
              {shown}
              <small className="ml-2 font-bold text-slate-700" style={{ fontSize: font * 0.36 }}>g</small>
            </span>
          </div>
          <div className="min-h-[64px] text-[24px] font-bold leading-snug text-[#b45309]">
            {light ? `⚠ ${MIN_WEIGHT_G}g보다 가벼워요. 맞는지 확인해 주세요` : ''}
          </div>
          <div className="mt-auto flex flex-col gap-3">
            <button
              type="button"
              disabled={!ok}
              onClick={() => onConfirm(grams)}
              className={`flex h-[104px] items-center justify-center rounded-3xl pb-[.12em] text-[44px] font-black leading-none ${ok ? 'bg-[#003057] text-white' : 'bg-slate-300 text-slate-500'}`}
            >
              입력할게요
            </button>
            <button type="button" onClick={onClose} className="flex h-[72px] items-center justify-center rounded-2xl border-[3px] border-slate-400 bg-white pb-[.12em] text-[30px] font-bold leading-none text-slate-700">
              취소
            </button>
          </div>
        </div>
        <div className="grid flex-1 grid-cols-3 gap-3">
          {KEYS.map((key) => {
            const special = key === 'clear' || key === 'back';
            return (
              <button
                key={key}
                type="button"
                onClick={() => setValue((v) => pressKey(v, key))}
                className={`flex h-[118px] items-center justify-center rounded-3xl border-[3px] pb-[.1em] font-black leading-none ${special ? 'border-slate-300 bg-slate-100 text-[30px] text-slate-700' : 'border-slate-300 bg-white text-[56px] text-[#1a1a2e]'}`}
              >
                {KEY_LABEL[key] ?? key}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
