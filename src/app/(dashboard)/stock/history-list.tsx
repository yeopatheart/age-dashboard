'use client';
import { useState } from 'react';
import { stockTimeText, type StockHistoryItem } from '@/lib/stock/events';
import { voidStockEvent } from './actions';

// 최근 전수조사·발주·입고 기록(취소되지 않은 것). 잘못 넣은 기록은 취소하면 계산에서만 빠지고 기록은 남는다. 화면 맨 아래 "자세히"에 접어 둔다.
const historyText = (h: StockHistoryItem): string =>
  h.kind === 'count' ? `${h.boxName} ${h.quantity}장 세기 (${h.todayDeducted ? '저녁' : '아침'})` : `${h.kind === 'order' ? '발주' : '도착'} ${h.boxName} ${h.bundles}묶음 (${h.quantity}장)`;

export function HistoryList({ items, canEdit, onChanged }: { items: StockHistoryItem[]; canEdit: boolean; onChanged: (message: string) => void }) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const cancel = async (item: StockHistoryItem) => {
    if (busyId) return;
    if (!window.confirm(`이 기록을 취소할까요?\n${historyText(item)}\n취소해도 기록은 남고 계산에서만 빠져요.`)) return;
    setBusyId(item.id);
    setError(null);
    try {
      const result = await voidStockEvent(item.id);
      if (result.error) setError(result.error);
      else onChanged('기록을 취소했어요.');
    } catch {
      setError('취소하지 못했어요. 연결을 확인하고 다시 눌러 주세요.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="hl-root">
      {error && <p className="ak-error" role="alert">{error}</p>}
      <ol>
        {items.map((item) => (
          <li key={item.id}>
            <span className="hl-time">{stockTimeText(item.at)}</span>
            <span className="hl-text">{historyText(item)}</span>
            <span className="hl-by">{item.by}</span>
            {canEdit && <button type="button" className="hl-cancel" onClick={() => void cancel(item)} disabled={busyId !== null}>취소</button>}
          </li>
        ))}
        {items.length === 0 && <li className="hl-empty">아직 기록이 없어요.</li>}
      </ol>
      <style>{`
        .hl-root ol { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
        .hl-root li { display: flex; flex-wrap: wrap; align-items: center; gap: 0.2rem 0.6rem; padding: 0.5rem 0; border-top: 1px solid var(--border); font-size: var(--fs-sm); }
        .hl-root li:first-child { border-top: 0; }
        .hl-time { font-weight: 800; font-variant-numeric: tabular-nums; }
        .hl-text { font-weight: 700; flex: 1 1 10rem; }
        .hl-by { color: #64748b; }
        .hl-cancel { min-height: 44px; padding: 0 0.7rem; border: 0; background: none; color: #b91c1c; font-size: var(--fs-sm); font-weight: 700; cursor: pointer; text-decoration: underline; }
        .hl-empty { color: #64748b; }
      `}</style>
    </div>
  );
}
