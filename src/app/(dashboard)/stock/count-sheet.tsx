'use client';
import { useState } from 'react';
import { defaultTodayDeducted } from '@/lib/stock/status';
import type { StockRow } from '@/lib/stock/overview';
import { saveStockCounts } from './actions';
import { Sheet } from './sheet';

// 다시 세기(첫 사용에는 전수조사). 센 박스만 입력하고 비워 둔 종류는 그대로 둔다. "언제 세셨어요?"는 지금 시각으로 기본값을 골라 두고(14시 전 아침, 이후 저녁) 바꿀 수 있다.
// 계산상 장수를 칸 아래에 보여 줘서 숫자 실수를 줄이고, 추정과 하루 평균 사용량 이상 차이가 나면 저장 전에 한 번 확인한다.
export function CountSheet({ rows, firstTime, onClose, onSaved }: { rows: StockRow[]; firstTime: boolean; onClose: () => void; onSaved: (message: string) => void }) {
  const [qty, setQty] = useState<Record<string, string>>({});
  const [evening, setEvening] = useState<boolean>(() => defaultTodayDeducted(new Date()));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (busy) return;
    const entries: { boxId: string; quantity: number; row: StockRow }[] = [];
    for (const row of rows) {
      const raw = (qty[row.box.id] ?? '').trim();
      if (raw === '') continue;
      const quantity = Number(raw);
      if (!Number.isInteger(quantity) || quantity < 0) return setError(`${row.box.name}: 수량은 0 이상의 정수로 입력해 주세요.`);
      entries.push({ boxId: row.box.id, quantity, row });
    }
    if (entries.length === 0) return setError('센 수량을 하나 이상 입력해 주세요.');

    const far = entries.filter(({ quantity, row }) => row.estimate && row.burn && row.burn.perDay > 0 && Math.abs(quantity - row.estimate.quantity) >= row.burn.perDay);
    if (far.length > 0) {
      const lines = far.map(({ quantity, row }) => `- ${row.box.name}: 계산상 ${row.estimate?.quantity}장, 입력 ${quantity}장`).join('\n');
      if (!window.confirm(`계산한 숫자와 많이 달라요. 맞나요?\n${lines}`)) return;
    }

    setBusy(true);
    setError(null);
    try {
      const result = await saveStockCounts({ entries: entries.map(({ boxId, quantity }) => ({ boxId, quantity })), todayDeducted: evening });
      if (result.error) setError(result.error);
      else onSaved(`${entries.length}종류를 저장했어요.`);
    } catch {
      setError('저장하지 못했어요. 연결을 확인하고 다시 눌러 주세요. 입력한 값은 그대로 있어요.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet
      title={firstTime ? '박스 전수조사' : '다시 세기'}
      onClose={onClose}
      footer={
        <>
          {error && <p className="ak-error" role="alert">{error}</p>}
          <button type="button" className="ak-btn ak-btn-primary cs-save" onClick={() => void submit()} disabled={busy}>{busy ? '저장 중…' : '저장'}</button>
        </>
      }
    >
      {firstTime && <p className="cs-help">처음이에요. 박스를 종류별로 전부 세어서 입력해 주세요. 이 숫자가 기준이 되고, 앞으로는 박스 할당을 제출한 만큼 자동으로 빠져요.</p>}
      <fieldset className="cs-when">
        <legend>언제 세셨어요?</legend>
        <div className="cs-seg" role="radiogroup" aria-label="언제 세셨어요">
          <button type="button" role="radio" aria-checked={!evening} className={!evening ? 'cs-on' : ''} onClick={() => setEvening(false)}>아침<small>오늘 쓰기 전</small></button>
          <button type="button" role="radio" aria-checked={evening} className={evening ? 'cs-on' : ''} onClick={() => setEvening(true)}>저녁<small>오늘 다 쓴 뒤</small></button>
        </div>
      </fieldset>
      <p className="cs-help">센 박스만 입력하세요. 안 센 박스는 비워 두면 그대로예요.</p>
      <div className="cs-rows">
        {rows.map((row) => (
          <label key={row.box.id} className="cs-row">
            <span className="cs-name">
              <b>{row.box.name}</b>
              <small>{row.estimate ? `계산상 ${row.estimate.quantity}장` : '아직 센 적 없어요'}</small>
            </span>
            <span className="cs-field">
              <input className="ak-input" type="number" inputMode="numeric" min="0" step="1" placeholder="장" aria-label={`${row.box.name} 센 수량(장)`} value={qty[row.box.id] ?? ''} onChange={(e) => setQty({ ...qty, [row.box.id]: e.target.value })} />
            </span>
          </label>
        ))}
      </div>
      <style>{`
        .cs-help { margin: 0; font-size: var(--fs-sm); color: #475569; line-height: 1.5; }
        .cs-when { border: 0; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 0.4rem; }
        .cs-when legend { font-size: var(--fs-sm); font-weight: 800; padding: 0; margin-bottom: 0.3rem; }
        .cs-seg { display: grid; grid-template-columns: 1fr 1fr; border: 1px solid #94a3b8; border-radius: 12px; overflow: hidden; }
        .cs-seg button { min-height: 52px; border: 0; background: #fff; font-size: var(--fs-md); font-weight: 800; color: #334155; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 0.1rem; cursor: pointer; }
        .cs-seg button + button { border-left: 1px solid #94a3b8; }
        .cs-seg small { font-size: var(--fs-xs); font-weight: 600; opacity: 0.85; }
        .cs-seg .cs-on { background: var(--primary); color: #fff; }
        .cs-rows { display: flex; flex-direction: column; }
        .cs-row { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; padding: 0.55rem 0; border-top: 1px solid var(--border); min-height: 56px; }
        .cs-row:first-child { border-top: 0; }
        .cs-name { display: flex; flex-direction: column; gap: 0.1rem; min-width: 0; font-size: var(--fs-md); }
        .cs-name small { font-size: var(--fs-xs); color: #64748b; }
        .cs-field { flex: none; width: 6.5rem; }
        .cs-field input { text-align: right; font-size: var(--input-fs); min-height: 44px; }
        .cs-save { min-height: var(--cta-h); font-size: var(--fs-md); }
      `}</style>
    </Sheet>
  );
}
