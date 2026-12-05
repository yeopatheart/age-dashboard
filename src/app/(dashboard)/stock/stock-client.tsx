'use client';
import { useState } from 'react';
import { ClipboardCheck, TriangleAlert } from 'lucide-react';
import { useNotice } from '@/components/admin/admin-kit';
import type { StockHistoryItem } from '@/lib/stock/events';
import type { StockRow } from '@/lib/stock/overview';
import { saveStockCounts } from './actions';
import { HistoryList, OrderPanel, ReceiptPanel } from './trade-panels';

// 박스 종류별 카드와 전수조사·재조사·발주·입고 입력. 계산은 lib/stock이 하고, 이 화면은 보여 주고 입력만 받는다.
// 저장은 서버 액션이 revalidatePath로 화면을 새로 그리므로 router.refresh()를 따로 부르지 않는다.
const fmt1 = (n: number) => String(Math.round(n * 10) / 10);
const ymd = (d: string) => `${d.slice(5, 7)}/${d.slice(8, 10)}`;

type Panel = 'count' | 'order' | 'receipt' | null;

export function StockClient({ rows, history, unlinkedBoxes, today, canEdit, targetDays, companyName, initialPanel }: { rows: StockRow[]; history: StockHistoryItem[]; unlinkedBoxes: number; today: string; canEdit: boolean; targetDays: number; companyName: string; initialPanel: Panel }) {
  const [panel, setPanel] = useState<Panel>(canEdit ? initialPanel : null);
  const [qty, setQty] = useState<Record<string, string>>({});
  const [deducted, setDeducted] = useState<'yes' | 'no' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useNotice();
  const firstTime = rows.length > 0 && rows.every((r) => r.count === null);

  const openCount = () => {
    setQty({});
    setDeducted(null);
    setError(null);
    setPanel('count');
  };
  const saved = (message: string) => {
    setPanel(null);
    setNotice(message);
  };

  const submit = async () => {
    if (busy) return;
    const entries: { boxId: string; quantity: number; row: StockRow }[] = [];
    for (const row of rows) {
      const raw = (qty[row.box.id] ?? '').trim();
      if (raw === '') continue; // 비워 두면 이번에 세지 않은 것으로 본다
      const quantity = Number(raw);
      if (!Number.isInteger(quantity) || quantity < 0) {
        setError(`${row.box.name}: 수량은 0 이상의 정수로 입력해 주세요.`);
        return;
      }
      entries.push({ boxId: row.box.id, quantity, row });
    }
    if (entries.length === 0) return setError('센 수량을 하나 이상 입력해 주세요.');
    if (deducted === null) return setError('오늘 박스 할당 제출분이 이미 빠진 상태로 셌는지 골라 주세요.');

    // 추정과 그 종류 하루 평균 사용량 이상 차이가 나면 숫자 실수일 수 있어 한 번 확인한다(입력은 막지 않는다).
    const far = entries.filter(({ quantity, row }) => row.estimate && row.burn && row.burn.perDay > 0 && Math.abs(quantity - row.estimate.quantity) >= row.burn.perDay);
    if (far.length > 0) {
      const lines = far.map(({ quantity, row }) => `- ${row.box.name}: 추정 ${row.estimate?.quantity}장, 입력 ${quantity}장`).join('\n');
      if (!window.confirm(`추정과 많이 다릅니다. 맞나요?\n${lines}`)) return;
    }

    setBusy(true);
    setError(null);
    try {
      const result = await saveStockCounts({ entries: entries.map(({ boxId, quantity }) => ({ boxId, quantity })), todayDeducted: deducted === 'yes' });
      if (result.error) setError(result.error);
      else saved(`${entries.length}종류를 저장했습니다.`);
    } catch {
      setError('저장하지 못했습니다. 연결을 확인하고 다시 눌러 주세요. 입력한 값은 그대로 있습니다.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="sk-root">
      {notice && <p className="sk-notice" role="status">{notice}</p>}
      {firstTime && (
        <div className="sk-first" role="note">
          <ClipboardCheck size={18} aria-hidden />
          <span>
            <b>첫 전수조사를 입력해 주세요.</b> 박스를 종류별로 전부 세어 입력하면 그 숫자가 기준이 되고, 이후 박스 할당을 제출한 수만큼 자동으로 뺍니다. 센 적 없는 종류는 재고를 계산하지 않습니다.
          </span>
        </div>
      )}
      {unlinkedBoxes > 0 && (
        <p className="sk-warn" role="note">
          <TriangleAlert size={16} aria-hidden /> 박스 종류를 알 수 없는 제출 기록 {unlinkedBoxes}개(삭제된 박스 종류)는 재고에서 뺄 수 없습니다.
        </p>
      )}
      {canEdit && panel === null && (
        <div className="sk-buttons">
          <button type="button" className="ak-btn ak-btn-primary sk-cta" onClick={openCount}>{firstTime ? '전수조사 입력' : '재조사 입력'}</button>
          <button type="button" className="ak-btn sk-cta" onClick={() => setPanel('order')}>발주하기</button>
          <button type="button" className="ak-btn sk-cta" onClick={() => setPanel('receipt')}>입고 기록</button>
        </div>
      )}

      {canEdit && panel === 'order' && <OrderPanel rows={rows} targetDays={targetDays} companyName={companyName} onClose={() => setPanel(null)} onSaved={saved} />}
      {canEdit && panel === 'receipt' && <ReceiptPanel rows={rows} onClose={() => setPanel(null)} onSaved={saved} />}

      {panel === 'count' && (
        <form className="sk-form" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          <h2>{firstTime ? '전수조사' : '재조사'} 입력 <small>{today.slice(5).replace('-', '/')}</small></h2>
          <p className="sk-help">센 박스만 입력하세요. 비워 둔 종류는 그대로 둡니다.</p>
          <fieldset className="sk-radio">
            <legend>오늘 박스 할당 제출분이 이미 빠진 상태로 세셨나요?</legend>
            <label><input type="radio" name="deducted" checked={deducted === 'no'} onChange={() => setDeducted('no')} /> 아직 안 빠진 상태 (아침, 오늘 박스를 쓰기 전에 셌어요)</label>
            <label><input type="radio" name="deducted" checked={deducted === 'yes'} onChange={() => setDeducted('yes')} /> 이미 빠진 상태 (마감 후, 오늘 박스를 다 쓰고 셌어요)</label>
          </fieldset>
          <div className="sk-inputs">
            {rows.map((row) => (
              <label key={row.box.id} className="sk-input">
                <span>{row.box.name}{row.estimate && <small> 추정 {row.estimate.quantity}장</small>}</span>
                <input className="ak-input" inputMode="numeric" type="number" min="0" step="1" placeholder="장" value={qty[row.box.id] ?? ''} onChange={(e) => setQty({ ...qty, [row.box.id]: e.target.value })} />
              </label>
            ))}
          </div>
          {error && <p className="ak-error" role="alert">{error}</p>}
          <div className="sk-actions">
            <button type="button" className="ak-btn" onClick={() => setPanel(null)} disabled={busy}>취소</button>
            <button type="submit" className="ak-btn ak-btn-primary" disabled={busy}>{busy ? '저장 중…' : '저장'}</button>
          </div>
        </form>
      )}

      <ul className="sk-list">
        {rows.map((row) => (
          <li key={row.box.id} className="sk-card">
            <div className="sk-head">
              <strong>{row.box.name}</strong>
              {row.box.isMulbong && <span className="sk-tag">물봉</span>}
              {!row.box.isActive && <span className="sk-tag sk-tag-off">사용 안 함</span>}
            </div>
            {row.estimate ? (
              <>
                <p className="sk-big">
                  {row.estimate.quantity}<small>장</small>
                  {row.estimate.negative && <span className="sk-neg"><TriangleAlert size={14} aria-hidden /> 다시 세어 주세요</span>}
                </p>
                {row.incoming > 0 && <p className="sk-line">도착 예정: <b>{row.incoming}장</b>{row.box.bundleSize ? <small> ({fmt1(row.incoming / row.box.bundleSize)}묶음)</small> : null}</p>}
                <p className="sk-line">
                  재고 일수: <b>{row.days === null ? '계산할 수 없음' : `약 ${fmt1(row.days)}일치`}</b>
                  {row.days === null && <small> (사용 기록이 없어요)</small>}
                  {row.days !== null && row.incoming > 0 && <small> (도착 예정 포함)</small>}
                </p>
              </>
            ) : (
              <>
                <p className="sk-big sk-none">아직 센 적 없음</p>
                {row.incoming > 0 && <p className="sk-line">도착 예정: <b>{row.incoming}장</b></p>}
              </>
            )}
            <p className="sk-line sk-muted">
              하루 소진: {row.burn ? `${fmt1(row.burn.perDay)}장 (최근 ${row.burn.days}영업일${row.burn.short ? ', 데이터 부족' : ''})` : '기록 없음'}
            </p>
            {row.count && (
              <p className="sk-line sk-muted">
                마지막 조사: {ymd(row.count.date)} · {row.count.quantity}장 ({row.count.todayDeducted ? '마감 후' : '아침'} 기준)
                {row.estimate && row.estimate.received > 0 ? ` → 이후 입고 +${row.estimate.received}장` : ''} → 이후 제출 {row.estimate?.deducted ?? 0}장 차감
              </p>
            )}
          </li>
        ))}
        {rows.length === 0 && <li className="sk-muted">등록된 박스 종류가 없습니다. 박스 관리에서 먼저 등록해 주세요.</li>}
      </ul>

      <HistoryList items={history} canEdit={canEdit} onChanged={saved} />

      <style>{`
        .sk-root { display: flex; flex-direction: column; gap: var(--space-block); min-width: 0; }
        .sk-notice { margin: 0; padding: 0.55rem 0.9rem; border-radius: var(--radius-lg); background: #ecfdf5; border: 1px solid #6ee7b7; color: #065f46; font-size: var(--fs-sm); font-weight: 700; }
        .sk-first { display: flex; gap: 0.6rem; align-items: flex-start; padding: var(--space-card); border-radius: var(--radius-lg); background: #eff6ff; border: 1px solid #93c5fd; color: #1e3a8a; font-size: var(--fs-sm); line-height: 1.5; }
        .sk-warn { margin: 0; display: flex; gap: 0.4rem; align-items: center; font-size: var(--fs-sm); color: #92400e; }
        .sk-warn-text { margin: 0; font-size: var(--fs-sm); color: #92400e; }
        .sk-buttons { display: flex; gap: 0.5rem; flex-wrap: wrap; }
        .sk-cta { min-height: var(--cta-h); }
        .sk-form { background: #fff; border: 1px solid var(--border); border-radius: var(--radius-lg); box-shadow: var(--shadow-sm); padding: var(--space-card); display: flex; flex-direction: column; gap: var(--space-inner); }
        .sk-form h2 { margin: 0; font-size: var(--fs-lg); font-weight: 800; }
        .sk-form h2 small { font-size: var(--fs-sm); color: var(--muted-foreground); margin-left: 0.4rem; font-weight: 600; }
        .sk-help { margin: 0; font-size: var(--fs-sm); color: var(--muted-foreground); }
        .sk-radio { border: 1px solid var(--border); border-radius: var(--radius-lg); padding: 0.6rem 0.8rem; display: flex; flex-direction: column; gap: 0.45rem; font-size: var(--fs-sm); }
        .sk-radio legend { font-weight: 800; padding: 0 0.3rem; }
        .sk-radio label { display: flex; gap: 0.5rem; align-items: flex-start; min-height: var(--ctl-h); }
        .sk-inputs { display: grid; grid-template-columns: repeat(auto-fill, minmax(14rem, 1fr)); gap: 0.6rem; }
        .sk-input { display: flex; flex-direction: column; gap: 0.25rem; font-size: var(--fs-sm); font-weight: 700; }
        .sk-input small { font-weight: 500; color: var(--muted-foreground); }
        .sk-actions { display: flex; gap: 0.5rem; justify-content: flex-end; flex-wrap: wrap; }
        .sk-trades { display: flex; flex-direction: column; gap: 0.5rem; }
        .sk-trade { border: 1px solid var(--border); border-radius: var(--radius-lg); padding: 0.55rem 0.75rem; display: flex; flex-direction: column; gap: 0.35rem; }
        .sk-trade-on { border-color: var(--primary); background: var(--primary-light); }
        .sk-trade-head { display: flex; align-items: center; gap: 0.5rem; font-size: var(--fs-md); min-height: var(--ctl-h); }
        .sk-trade-head small { color: var(--muted-foreground); font-size: var(--fs-sm); }
        .sk-trade-info { margin: 0; font-size: var(--fs-sm); color: #334155; }
        .sk-trade-inputs { display: flex; gap: 0.6rem; flex-wrap: wrap; }
        .sk-trade-inputs label { display: flex; flex-direction: column; gap: 0.2rem; font-size: var(--fs-xs); font-weight: 700; color: var(--muted-foreground); }
        .sk-trade-inputs input { width: 7.5rem; }
        .sk-msg { display: flex; flex-direction: column; gap: 0.25rem; font-size: var(--fs-sm); font-weight: 700; }
        .sk-list { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(17rem, 1fr)); gap: var(--space-block); }
        .sk-card { background: #fff; border: 1px solid var(--border); border-radius: var(--radius-lg); box-shadow: var(--shadow-sm); padding: var(--space-card); display: flex; flex-direction: column; gap: 0.3rem; min-width: 0; }
        .sk-head { display: flex; align-items: center; gap: 0.4rem; font-size: var(--fs-md); }
        .sk-tag { font-size: var(--fs-xs); font-weight: 800; padding: 0 0.45rem; border-radius: 6px; background: #eff6ff; color: #1d4ed8; }
        .sk-tag-off { background: #f1f5f9; color: #475569; }
        .sk-big { margin: 0; font-size: var(--fs-num); font-weight: 900; display: flex; align-items: baseline; gap: 0.3rem; flex-wrap: wrap; }
        .sk-big small { font-size: var(--fs-sm); font-weight: 700; color: var(--muted-foreground); }
        .sk-none { font-size: var(--fs-md); color: var(--muted-foreground); font-weight: 700; }
        .sk-neg { display: inline-flex; align-items: center; gap: 0.25rem; font-size: var(--fs-sm); font-weight: 800; color: #b91c1c; }
        .sk-line { margin: 0; font-size: var(--fs-sm); }
        .sk-muted { color: var(--muted-foreground); }
        p.sk-muted { margin: 0; font-size: var(--fs-sm); }
        .sk-hist { background: #fff; border: 1px solid var(--border); border-radius: var(--radius-lg); padding: 0.6rem var(--space-card); font-size: var(--fs-sm); }
        .sk-hist > summary { cursor: pointer; font-weight: 800; font-size: var(--fs-md); }
        .sk-hist ol { list-style: none; margin: 0.5rem 0 0; padding: 0; display: flex; flex-direction: column; gap: 0.35rem; }
        .sk-hist li { display: flex; gap: 0.5rem; align-items: center; flex-wrap: wrap; border-top: 1px solid var(--border); padding-top: 0.35rem; }
        .sk-hist-time { font-weight: 800; font-variant-numeric: tabular-nums; }
        .sk-hist-by { color: var(--muted-foreground); font-weight: 700; }
        .sk-hist-text { font-weight: 700; }
        .sk-hist-cancel { margin-left: auto; min-height: var(--ctl-h); }
      `}</style>
    </div>
  );
}
