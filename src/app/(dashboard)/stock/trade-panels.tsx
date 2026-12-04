'use client';
import { useState } from 'react';
import { stockTimeText, type StockHistoryItem } from '@/lib/stock/events';
import { buildStockOrderMessage } from '@/lib/stock/order-message';
import type { StockRow } from '@/lib/stock/overview';
import { suggestOrder } from '@/lib/stock/trade';
import { useShareText } from '@/lib/use-share-text';
import { saveStockOrders, saveStockReceipts, voidStockEvent } from './actions';

// 박스 재고의 발주·입고·내역 패널(S2). 계산은 lib/stock이 하고, 이 파일은 입력을 받고 보여 준다.
// 저장·취소는 서버 액션이 revalidatePath로 화면을 새로 그리므로 router.refresh()를 따로 부르지 않는다.
const wholeOr = (raw: string | undefined): number => {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
};

// ─── 발주 ───────────────────────────────────────────────────────────────────
// 부족한 종류를 고르고(추정 재고·도착 예정·하루 소진·확보 일수로 계산한 추천 묶음 수가 채워진다), 필요하면 추가 수량(장)을 더해 묶음 수를 다시 계산한 뒤,
// 주문 글을 복사·공유해서 업체에 보내고 "발주 완료로 기록"을 누른다. 글 보내기와 기록은 따로다(앱이 업체로 보내지 않는다).
export function OrderPanel({ rows, targetDays, companyName, onClose, onSaved }: { rows: StockRow[]; targetDays: number; companyName: string; onClose: () => void; onSaved: (message: string) => void }) {
  const orderable = rows.filter((r) => r.box.bundleSize !== null && r.box.isActive);
  const noSize = rows.filter((r) => r.box.bundleSize === null && r.box.isActive);
  const suggestionOf = (row: StockRow, extra: number) =>
    row.estimate ? suggestOrder({ stock: row.estimate.quantity, incoming: row.incoming, perDay: row.burn?.perDay ?? null, targetDays, extra, bundleSize: row.box.bundleSize }) : null;

  const [extra, setExtra] = useState<Record<string, string>>({});
  const [bundleEdit, setBundleEdit] = useState<Record<string, string>>({}); // 사람이 직접 고친 묶음 수(추가 수량을 바꾸면 그 종류는 다시 계산한다)
  const [selected, setSelected] = useState<Record<string, boolean>>(() => Object.fromEntries(orderable.map((r) => [r.box.id, (suggestionOf(r, 0)?.bundles ?? 0) > 0])));
  const [custom, setCustom] = useState<string | null>(null); // 글을 직접 고쳤으면 그 글(선택을 바꾸면 다시 만든 글로 돌아간다)
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { canShare, copiedKey, copy, share } = useShareText();

  const bundlesOf = (row: StockRow): number => {
    const edited = bundleEdit[row.box.id];
    return edited !== undefined ? wholeOr(edited) : (suggestionOf(row, wholeOr(extra[row.box.id]))?.bundles ?? 0);
  };
  const picks = orderable.flatMap((row) => (selected[row.box.id] && bundlesOf(row) > 0 ? [{ row, bundles: bundlesOf(row) }] : []));
  const generated = buildStockOrderMessage(companyName, picks.map(({ row, bundles }) => ({ boxName: row.box.name, bundles, bundleSize: row.box.bundleSize as number })));
  const message = custom ?? generated;

  const record = async () => {
    if (busy || picks.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const result = await saveStockOrders({ entries: picks.map(({ row, bundles }) => ({ boxId: row.box.id, bundles })) });
      if (result.error) setError(result.error);
      else onSaved(`${picks.length}종류 발주 완료를 기록했습니다. 입고되면 입고를 기록해 주세요.`);
    } catch {
      setError('저장하지 못했습니다. 연결을 확인하고 다시 눌러 주세요.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="sk-form">
      <h2>발주하기 <small>확보 {targetDays}일치 기준</small></h2>
      <p className="sk-help">보낼 종류를 고르면 부족한 만큼 묶음 수가 채워집니다. 더 필요하면 추가 수량(장)을 넣으세요. 묶음 수가 다시 계산됩니다.</p>
      {noSize.length > 0 && <p className="sk-warn-text">{noSize.map((r) => r.box.name).join(', ')}: 박스 관리에서 묶음당 장수를 입력하면 발주할 수 있습니다.</p>}
      <div className="sk-trades">
        {orderable.map((row) => {
          const id = row.box.id;
          const s = suggestionOf(row, wholeOr(extra[id]));
          return (
            <div key={id} className={`sk-trade ${selected[id] ? 'sk-trade-on' : ''}`}>
              <label className="sk-trade-head">
                <input type="checkbox" checked={!!selected[id]} onChange={(e) => { setSelected({ ...selected, [id]: e.target.checked }); setCustom(null); }} />
                <b>{row.box.name}</b>
                <small>{row.box.bundleSize}장/묶음</small>
              </label>
              <p className="sk-trade-info">
                {row.estimate ? `재고 ${row.estimate.quantity}장` : '아직 센 적 없음'}
                {row.incoming > 0 && ` · 도착 예정 ${row.incoming}장`}
                {row.burn && ` · 하루 ${Math.round(row.burn.perDay * 10) / 10}장`}
                {s ? ` → 추천 ${s.bundles}묶음 (${s.sheets}장)` : row.estimate ? '' : ' → 재고를 먼저 세어 주세요(묶음 수는 직접 입력)'}
              </p>
              <div className="sk-trade-inputs">
                <label>
                  <span>추가 수량(장)</span>
                  <input className="ak-input" type="number" inputMode="numeric" min="0" step="1" placeholder="0" value={extra[id] ?? ''} onChange={(e) => { setExtra({ ...extra, [id]: e.target.value }); const { [id]: _drop, ...rest } = bundleEdit; void _drop; setBundleEdit(rest); setCustom(null); }} />
                </label>
                <label>
                  <span>묶음 수</span>
                  <input className="ak-input" type="number" inputMode="numeric" min="0" step="1" value={bundleEdit[id] ?? String(s?.bundles ?? '')} onChange={(e) => { setBundleEdit({ ...bundleEdit, [id]: e.target.value }); setCustom(null); }} />
                </label>
              </div>
            </div>
          );
        })}
        {orderable.length === 0 && <p className="sk-muted">묶음당 장수가 입력된 박스 종류가 없습니다. 박스 관리에서 먼저 입력해 주세요.</p>}
      </div>
      <label className="sk-msg">
        <span>주문 글 (고쳐서 보내도 됩니다)</span>
        <textarea className="ak-input ak-textarea" rows={8} value={message} onChange={(e) => setCustom(e.target.value)} placeholder="보낼 종류를 고르면 주문 글이 만들어집니다." />
      </label>
      {error && <p className="ak-error" role="alert">{error}</p>}
      <div className="sk-actions">
        <button type="button" className="ak-btn" onClick={onClose} disabled={busy}>닫기</button>
        <button type="button" className="ak-btn" onClick={() => void copy('order', message)} disabled={!message}>{copiedKey === 'order' ? '복사됨' : '글 복사'}</button>
        <button type="button" className="ak-btn" onClick={() => void share('order', message)} disabled={!message || !canShare} title={canShare ? '' : '이 기기에서는 공유를 쓸 수 없어 복사를 쓰세요'}>공유</button>
        <button type="button" className="ak-btn ak-btn-primary" onClick={() => void record()} disabled={busy || picks.length === 0}>{busy ? '저장 중…' : '발주 완료로 기록'}</button>
      </div>
    </div>
  );
}

// ─── 입고 ───────────────────────────────────────────────────────────────────
// 박스가 도착하면 종류별 묶음 수를 입력한다. 재고에 바로 더해지고, 가장 오래된 미입고 발주부터 채워서 도착 예정이 줄어든다.
export function ReceiptPanel({ rows, onClose, onSaved }: { rows: StockRow[]; onClose: () => void; onSaved: (message: string) => void }) {
  const receivable = rows.filter((r) => r.box.bundleSize !== null && r.box.isActive);
  const [bundles, setBundles] = useState<Record<string, string>>(() =>
    Object.fromEntries(receivable.flatMap((r) => (r.incoming > 0 ? [[r.box.id, String(Math.ceil(r.incoming / (r.box.bundleSize as number)))]] : []))),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (busy) return;
    const entries = receivable.flatMap((r) => {
      const n = wholeOr(bundles[r.box.id]);
      return n > 0 ? [{ boxId: r.box.id, bundles: n }] : [];
    });
    if (entries.length === 0) return setError('도착한 묶음 수를 하나 이상 입력해 주세요.');
    setBusy(true);
    setError(null);
    try {
      const result = await saveStockReceipts({ entries });
      if (result.error) setError(result.error);
      else onSaved(`${entries.length}종류 입고를 기록했습니다.`);
    } catch {
      setError('저장하지 못했습니다. 연결을 확인하고 다시 눌러 주세요. 입력한 값은 그대로 있습니다.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="sk-form" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <h2>입고 기록</h2>
      <p className="sk-help">도착한 묶음 수만 입력하세요. 발주한 종류는 발주한 묶음 수가 채워져 있습니다.</p>
      <div className="sk-inputs">
        {receivable.map((row) => (
          <label key={row.box.id} className="sk-input">
            <span>{row.box.name}<small> {row.box.bundleSize}장/묶음{row.incoming > 0 ? ` · 도착 예정 ${row.incoming}장` : ''}</small></span>
            <input className="ak-input" type="number" inputMode="numeric" min="0" step="1" placeholder="묶음" value={bundles[row.box.id] ?? ''} onChange={(e) => setBundles({ ...bundles, [row.box.id]: e.target.value })} />
          </label>
        ))}
        {receivable.length === 0 && <p className="sk-muted">묶음당 장수가 입력된 박스 종류가 없습니다. 박스 관리에서 먼저 입력해 주세요.</p>}
      </div>
      {error && <p className="ak-error" role="alert">{error}</p>}
      <div className="sk-actions">
        <button type="button" className="ak-btn" onClick={onClose} disabled={busy}>취소</button>
        <button type="submit" className="ak-btn ak-btn-primary" disabled={busy}>{busy ? '저장 중…' : '입고 기록'}</button>
      </div>
    </form>
  );
}

// ─── 내역 ───────────────────────────────────────────────────────────────────
// 취소되지 않은 최근 전수조사·발주·입고. 잘못 넣은 기록은 취소(무효)하면 계산에서만 빠지고 기록은 남는다.
const historyText = (h: StockHistoryItem): string =>
  h.kind === 'count' ? `전수조사·재조사 ${h.boxName} ${h.quantity}장 (${h.todayDeducted ? '마감 후' : '아침'} 기준)` : `${h.kind === 'order' ? '발주' : '입고'} ${h.boxName} ${h.bundles}묶음 (${h.quantity}장)`;

export function HistoryList({ items, canEdit, onChanged }: { items: StockHistoryItem[]; canEdit: boolean; onChanged: (message: string) => void }) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const cancel = async (item: StockHistoryItem) => {
    if (busyId) return;
    if (!window.confirm(`이 기록을 취소할까요?\n${historyText(item)}\n취소해도 기록은 남고 계산에서만 빠집니다.`)) return;
    setBusyId(item.id);
    setError(null);
    try {
      const result = await voidStockEvent(item.id);
      if (result.error) setError(result.error);
      else onChanged('기록을 취소했습니다.');
    } catch {
      setError('취소하지 못했습니다. 연결을 확인하고 다시 눌러 주세요.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <details className="sk-hist">
      <summary>최근 기록 <span className="sk-muted">({items.length})</span></summary>
      {error && <p className="ak-error" role="alert">{error}</p>}
      <ol>
        {items.map((item) => (
          <li key={item.id}>
            <span className="sk-hist-time">{stockTimeText(item.at)}</span>
            <span className="sk-hist-by">{item.by}</span>
            <span className="sk-hist-text">{historyText(item)}</span>
            {canEdit && <button type="button" className="ak-btn sk-hist-cancel" onClick={() => void cancel(item)} disabled={busyId !== null}>취소</button>}
          </li>
        ))}
        {items.length === 0 && <li className="sk-muted">아직 기록이 없습니다.</li>}
      </ol>
    </details>
  );
}
