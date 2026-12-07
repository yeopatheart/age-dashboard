'use client';
import { Minus, Plus } from 'lucide-react';

// 묶음 수를 −/+로 조절하는 부품. 손가락으로 누르기 쉽게 44px 버튼이고, 숫자는 크게 보인다.
export function Stepper({ value, onChange, name, unit = '묶음', max = 1000 }: { value: number; onChange: (next: number) => void; name: string; unit?: string; max?: number }) {
  return (
    <span className="st-step">
      <button type="button" className="st-btn" onClick={() => onChange(Math.max(0, value - 1))} disabled={value <= 0} aria-label={`${name} ${unit} 줄이기`}>
        <Minus size={18} aria-hidden />
      </button>
      <span className="st-n" aria-live="polite">{value}<small>{unit}</small></span>
      <button type="button" className="st-btn" onClick={() => onChange(Math.min(max, value + 1))} disabled={value >= max} aria-label={`${name} ${unit} 늘리기`}>
        <Plus size={18} aria-hidden />
      </button>
      <style>{`
        .st-step { display: inline-flex; align-items: center; gap: 0.35rem; }
        .st-btn { width: 44px; height: 44px; border-radius: 12px; border: 1px solid #94a3b8; background: #fff; color: #0f172a; display: grid; place-items: center; cursor: pointer; }
        .st-btn:active:not(:disabled) { background: #f1f5f9; }
        .st-btn:disabled { opacity: 0.35; cursor: not-allowed; }
        .st-n { min-width: 4.2rem; text-align: center; font-size: var(--fs-num); font-weight: 900; line-height: 1; }
        .st-n small { font-size: var(--fs-sm); font-weight: 700; color: #64748b; margin-left: 0.15rem; }
      `}</style>
    </span>
  );
}
