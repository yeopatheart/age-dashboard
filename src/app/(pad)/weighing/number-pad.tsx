'use client';

import { useState } from 'react';
import { fitFontPx } from '@/lib/weighing/fit-text';
import { fmt } from './pad-ui';

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'clear', '0', 'back'] as const;
type Key = (typeof KEYS)[number];
const KEY_LABEL: Partial<Record<Key, string>> = { clear: '모두 지움', back: '←' };

interface Props {
  title: string;
  hint: string;
  unit: string; // 숫자 뒤에 붙는 글자("마리" · "g")
  initial: number | null;
  maxDigits: number;
  allowZero?: boolean;
  onConfirm: (value: number) => void;
  onClose: () => void;
}

// 숫자 하나를 적는 패드(바구니의 마리 수, 남은 물량). 비어 있는 채로 시작하고, 고칠 때는 지금 값을 보여 준다.
export function NumberPad({ title, hint, unit, initial, maxDigits, allowZero = false, onConfirm, onClose }: Props) {
  const [value, setValue] = useState(initial === null ? '' : String(initial));
  const count = value === '' ? 0 : Number(value);
  const ok = value !== '' && (allowZero || count >= 1);
  const press = (key: Key) =>
    setValue((v) => {
      if (key === 'clear') return '';
      if (key === 'back') return v.slice(0, -1);
      if (v === '' && key === '0' && !allowZero) return '';
      if (v === '0') return key;
      return v.length >= maxDigits ? v : v + key;
    });
  const shown = value === '' ? '0' : fmt(count);
  const font = fitFontPx(`${shown}${unit}`, 400, 104, 60);

  return (
    <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/55">
      <div className="flex w-[1040px] gap-8 rounded-[28px] bg-white p-8">
        <div className="flex w-[420px] flex-none flex-col gap-4">
          <div className="text-[38px] font-black leading-tight text-[#003057]">{title}</div>
          <div className="text-[24px] leading-snug text-slate-600">{hint}</div>
          <div className="flex h-[150px] items-center justify-end rounded-3xl border-[3px] border-[#003057] bg-[#f5f7fa] px-6">
            <span className={`whitespace-nowrap font-black leading-none tabular-nums ${ok ? 'text-[#1a1a2e]' : 'text-slate-400'}`} style={{ fontSize: font }}>
              {shown}
              <small className="ml-2 font-bold text-slate-700" style={{ fontSize: font * 0.36 }}>{unit}</small>
            </span>
          </div>
          <div className="mt-auto flex flex-col gap-3">
            <button
              type="button"
              disabled={!ok}
              onClick={() => onConfirm(count)}
              className={`flex h-[104px] items-center justify-center rounded-3xl pb-[.12em] text-[44px] font-black leading-none ${ok ? 'bg-[#003057] text-white' : 'bg-slate-300 text-slate-500'}`}
            >
              적었어요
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
                onClick={() => press(key)}
                className={`flex h-[118px] items-center justify-center rounded-3xl border-[3px] pb-[.1em] font-black leading-none ${special ? 'border-slate-300 bg-slate-100 text-[30px] text-slate-700' : 'border-slate-300 bg-white text-[52px] text-[#1a1a2e]'}`}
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
