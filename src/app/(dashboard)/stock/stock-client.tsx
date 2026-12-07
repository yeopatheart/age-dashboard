'use client';
import { useEffect, useRef, useState } from 'react';
import { Check, ClipboardCheck, Clock, Info, TriangleAlert } from 'lucide-react';
import { useNotice } from '@/components/admin/admin-kit';
import type { StockHistoryItem } from '@/lib/stock/events';
import type { StockRow } from '@/lib/stock/overview';
import { arrangeRows, summarize, type StockLevel } from '@/lib/stock/status';
import { voidStockEvent } from './actions';
import { CountSheet } from './count-sheet';
import { DetailSheet } from './detail-sheet';
import { HistoryList } from './history-list';
import { OrderSheet } from './order-sheet';
import { ReceiptSheet } from './receipt-sheet';

// 박스 재고 홈(결정: docs/decisions/2026-12-05-box-stock-mobile.md). 휴대폰에서 "지금 주문해야 하나?"에 먼저 답한다:
//  - 맨 위 한 줄 요약(발주 필요 / 곧 부족 / 모두 충분)과 [발주하기], 박스 카드는 급한 순서 + 상태 글자·아이콘·막대, 계산 근거는 카드를 누르면 나오는 상세로 옮겼다.
//  - 입력(발주·도착 확인·다시 세기)은 아래에서 올라오는 시트에서 하고, 자주 쓰는 동작은 엄지가 닿는 아래 고정 줄에 둔다. 안 센 박스는 접어 둔다.
// 저장은 서버 액션이 revalidatePath로 화면을 새로 그리므로 router.refresh()를 따로 부르지 않는다.
const fmt1 = (n: number) => String(Math.round(n * 10) / 10);
const UNDO_MS = 12_000;

type SheetState = { kind: 'count' } | { kind: 'order' } | { kind: 'receipt' } | { kind: 'detail'; boxId: string } | null;

const ICON: Record<StockLevel, typeof Check> = { recount: TriangleAlert, order: TriangleAlert, soon: Clock, ok: Check, unknown: Info, uncounted: Info };

export function StockClient({ rows, history, unlinkedBoxes, today, canEdit, targetDays, alertDays, companyName, initialPanel }: { rows: StockRow[]; history: StockHistoryItem[]; unlinkedBoxes: number; today: string; canEdit: boolean; targetDays: number; alertDays: number; companyName: string; initialPanel: 'order' | null }) {
  const [sheet, setSheet] = useState<SheetState>(canEdit && initialPanel === 'order' ? { kind: 'order' } : null);
  const [showUncounted, setShowUncounted] = useState(false);
  const [notice, setNotice] = useNotice();
  const [undo, setUndo] = useState<{ ids: string[]; message: string } | null>(null);
  const [undoBusy, setUndoBusy] = useState(false);
  const [undoError, setUndoError] = useState<string | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(undoTimer.current), []);

  const { shown, uncounted, firstTime } = arrangeRows(rows, alertDays, targetDays, today);
  const summary = summarize(shown);
  const waiting = rows.filter((r) => r.incoming > 0).length;

  const saved = (message: string) => {
    setSheet(null);
    setNotice(message);
  };
  const recorded = (ids: string[], message: string) => {
    setSheet(null);
    setNotice(null);
    setUndoError(null);
    setUndo({ ids, message });
    clearTimeout(undoTimer.current);
    undoTimer.current = setTimeout(() => setUndo(null), UNDO_MS);
  };
  const undoNow = async () => {
    if (!undo || undoBusy) return;
    setUndoBusy(true);
    setUndoError(null);
    try {
      for (const id of undo.ids) {
        const result = await voidStockEvent(id);
        if (result.error) {
          setUndoError(result.error);
          return;
        }
      }
      clearTimeout(undoTimer.current);
      setUndo(null);
      setNotice('방금 기록을 되돌렸어요.');
    } catch {
      setUndoError('되돌리지 못했어요. 연결을 확인하고 다시 눌러 주세요.');
    } finally {
      setUndoBusy(false);
    }
  };

  const detail = sheet?.kind === 'detail' ? [...shown, ...uncounted].find((s) => s.row.box.id === sheet.boxId) : undefined;
  const names = (list: typeof shown) => list.map((s) => s.row.box.name).join(', ');

  return (
    <div className="sk-root">
      {notice && <p className="sk-notice" role="status">{notice}</p>}
      {undo && (
        <div className="sk-undo" role="status">
          <span>{undo.message}</span>
          <button type="button" onClick={() => void undoNow()} disabled={undoBusy}>{undoBusy ? '되돌리는 중…' : '되돌리기'}</button>
          {undoError && <span className="sk-undo-error">{undoError}</span>}
        </div>
      )}

      <div className="sk-banners">
        {firstTime ? (
          <div className="sk-banner sk-b-info">
            <p className="sk-b-title"><ClipboardCheck size={18} aria-hidden /> 처음이에요. 박스를 먼저 세어 주세요</p>
            <p className="sk-b-text">박스를 종류별로 전부 세어 입력하면 그 숫자가 기준이 돼요. 그 뒤로는 박스 할당을 제출한 만큼 자동으로 빠져요.</p>
            {canEdit ? <button type="button" className="ak-btn ak-btn-primary sk-b-btn" onClick={() => setSheet({ kind: 'count' })}>전수조사 시작</button> : <p className="sk-b-text">입력 권한이 있는 분이 첫 전수조사를 입력해야 해요.</p>}
          </div>
        ) : (
          <>
            {summary.recount.length > 0 && (
              <div className="sk-banner sk-b-danger">
                <p className="sk-b-title"><TriangleAlert size={18} aria-hidden /> 다시 세어야 할 박스가 있어요 · {summary.recount.length}종류</p>
                <p className="sk-b-text">{names(summary.recount)}: 계산한 재고가 0보다 적어요. 도착 기록이 빠졌을 수 있어요.</p>
                {canEdit && <button type="button" className="ak-btn sk-b-btn" onClick={() => setSheet({ kind: 'count' })}>다시 세기</button>}
              </div>
            )}
            {summary.order.length > 0 ? (
              <div className="sk-banner sk-b-warn">
                <p className="sk-b-title"><TriangleAlert size={18} aria-hidden /> 발주가 필요해요 · {summary.order.length}종류</p>
                <p className="sk-b-text">{names(summary.order)}{summary.soon.length > 0 ? ` (곧 부족: ${names(summary.soon)})` : ''}</p>
                {canEdit && <button type="button" className="ak-btn ak-btn-primary sk-b-btn" onClick={() => setSheet({ kind: 'order' })}>발주하기</button>}
              </div>
            ) : summary.soon.length > 0 ? (
              <div className="sk-banner sk-b-soon">
                <p className="sk-b-title"><Clock size={18} aria-hidden /> 곧 부족한 박스가 있어요 · {summary.soon.length}종류</p>
                <p className="sk-b-text">{names(summary.soon)}: 내일이면 발주가 필요해질 수 있어요.</p>
                {canEdit && <button type="button" className="ak-btn sk-b-btn" onClick={() => setSheet({ kind: 'order' })}>발주하기</button>}
              </div>
            ) : summary.recount.length === 0 && shown.length > 0 ? (
              <div className="sk-banner sk-b-ok">
                <p className="sk-b-title"><Check size={18} aria-hidden /> 박스가 모두 충분해요</p>
              </div>
            ) : null}
          </>
        )}
      </div>

      {shown.length > 0 && (
        <ul className="sk-list">
          {shown.map(({ row, status }) => {
            const Icon = ICON[status.level];
            return (
              <li key={row.box.id}>
                <button type="button" className={`sk-card sk-lv-${status.level}`} onClick={() => setSheet({ kind: 'detail', boxId: row.box.id })} aria-label={`${row.box.name}, ${status.label}, 재고 ${row.estimate?.quantity ?? 0}장. 자세히 보기`}>
                  <span className="sk-top">
                    <span className="sk-name">{row.box.name}{row.box.isMulbong && <em>물봉</em>}</span>
                    <span className={`sk-chip sk-chip-${status.level}`}><Icon size={13} aria-hidden />{status.label}</span>
                  </span>
                  <span className="sk-mid">
                    <span className="sk-big">{row.estimate?.quantity ?? 0}<small>장</small></span>
                    <span className="sk-days">{row.days === null ? '사용 기록이 없어요' : `약 ${fmt1(row.days)}일치`}</span>
                  </span>
                  <span className="sk-gauge" aria-hidden><i className={`sk-g-${status.level}`} style={{ width: `${Math.round(status.fill * 100)}%` }} /></span>
                  {row.incoming > 0 && <span className="sk-incoming">도착 예정 {row.incoming}장</span>}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {uncounted.length > 0 && !firstTime && (
        <div className="sk-more">
          <button type="button" onClick={() => setShowUncounted(!showUncounted)} aria-expanded={showUncounted}>센 적 없는 박스 {uncounted.length}종 {showUncounted ? '접기' : '보기'}</button>
          {showUncounted && (
            <p>{uncounted.map((u) => u.row.box.name).join(', ')}<br />다시 세기에서 입력하면 여기에 나타나요.</p>
          )}
        </div>
      )}

      <details className="sk-details">
        <summary>자세히 · 최근 기록</summary>
        {unlinkedBoxes > 0 && (
          <p className="sk-unlinked"><TriangleAlert size={15} aria-hidden /> 박스 종류를 알 수 없는 제출 기록 {unlinkedBoxes}개(삭제된 박스 종류)는 재고에서 뺄 수 없어요.</p>
        )}
        <HistoryList items={history} canEdit={canEdit} onChanged={saved} />
      </details>

      {canEdit && !firstTime && (
        <div className="sk-dock">
          <button type="button" className="ak-btn sk-dock-btn" onClick={() => setSheet({ kind: 'receipt' })}>도착 확인{waiting > 0 ? ` (${waiting})` : ''}</button>
          <button type="button" className="ak-btn sk-dock-btn" onClick={() => setSheet({ kind: 'count' })}>다시 세기</button>
        </div>
      )}

      {canEdit && sheet?.kind === 'count' && <CountSheet rows={rows} firstTime={firstTime} onClose={() => setSheet(null)} onSaved={saved} />}
      {canEdit && sheet?.kind === 'order' && <OrderSheet rows={rows} targetDays={targetDays} companyName={companyName} onClose={() => setSheet(null)} onRecorded={recorded} />}
      {canEdit && sheet?.kind === 'receipt' && <ReceiptSheet rows={rows} onClose={() => setSheet(null)} onRecorded={recorded} />}
      {detail && <DetailSheet row={detail.row} status={detail.status} canEdit={canEdit} onRecount={() => setSheet({ kind: 'count' })} onClose={() => setSheet(null)} />}

      <style>{`
        .sk-root { display: flex; flex-direction: column; gap: 0.8rem; min-width: 0; }
        .sk-notice { margin: 0; padding: 0.7rem 0.9rem; border-radius: 12px; background: #ecfdf5; border: 1px solid #6ee7b7; color: #065f46; font-size: var(--fs-md); font-weight: 700; }
        .sk-undo { display: flex; align-items: center; flex-wrap: wrap; gap: 0.3rem 0.8rem; padding: 0.35rem 0.4rem 0.35rem 0.9rem; border-radius: 12px; background: #0f172a; color: #fff; font-size: var(--fs-md); font-weight: 700; }
        .sk-undo > span:first-child { flex: 1 1 12rem; }
        .sk-undo button { min-height: 44px; padding: 0 1rem; border-radius: 10px; border: 1px solid #fff; background: transparent; color: #fff; font-weight: 800; cursor: pointer; }
        .sk-undo-error { flex-basis: 100%; color: #fecaca; font-size: var(--fs-sm); }
        .sk-banners { display: flex; flex-direction: column; gap: 0.6rem; }
        .sk-banner { border-radius: 14px; padding: 0.85rem 0.95rem; display: flex; flex-direction: column; gap: 0.5rem; border: 1px solid; }
        .sk-b-title { margin: 0; display: flex; align-items: center; gap: 0.4rem; font-size: var(--fs-lg); font-weight: 900; }
        .sk-b-text { margin: 0; font-size: var(--fs-sm); line-height: 1.5; }
        .sk-b-btn { min-height: var(--cta-h); font-size: var(--fs-md); width: 100%; }
        .sk-b-warn { background: #fffbeb; border-color: #fcd34d; color: #78350f; }
        .sk-b-soon { background: #fffbeb; border-color: #fde68a; color: #78350f; }
        .sk-b-danger { background: #fef2f2; border-color: #fca5a5; color: #991b1b; }
        .sk-b-info { background: #eff6ff; border-color: #93c5fd; color: #1e3a8a; }
        .sk-b-ok { background: #ecfdf5; border-color: #6ee7b7; color: #065f46; }
        .sk-list { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: 0.6rem; }
        .sk-card { width: 100%; text-align: left; background: #fff; border: 1px solid var(--border); border-left-width: 5px; border-radius: 14px; padding: 0.75rem 0.85rem; display: flex; flex-direction: column; gap: 0.45rem; cursor: pointer; font: inherit; color: inherit; min-height: 44px; }
        .sk-card:active { background: #f8fafc; }
        .sk-lv-order, .sk-lv-recount { border-left-color: #dc2626; }
        .sk-lv-soon { border-left-color: #d97706; }
        .sk-lv-ok { border-left-color: #16a34a; }
        .sk-lv-unknown { border-left-color: #94a3b8; }
        .sk-top { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; }
        .sk-name { font-size: var(--fs-md); font-weight: 800; display: inline-flex; align-items: center; gap: 0.4rem; }
        .sk-name em { font-style: normal; font-size: var(--fs-xs); font-weight: 800; padding: 0 0.4rem; border-radius: 6px; background: #eff6ff; color: #1d4ed8; }
        .sk-chip { display: inline-flex; align-items: center; gap: 0.25rem; font-size: var(--fs-xs); font-weight: 800; padding: 0.15rem 0.6rem; border-radius: 999px; white-space: nowrap; }
        .sk-chip-order, .sk-chip-recount { background: #fef2f2; color: #991b1b; }
        .sk-chip-soon { background: #fffbeb; color: #78350f; }
        .sk-chip-ok { background: #ecfdf5; color: #065f46; }
        .sk-chip-unknown, .sk-chip-uncounted { background: #f1f5f9; color: #475569; }
        .sk-mid { display: flex; align-items: baseline; justify-content: space-between; gap: 0.5rem; }
        .sk-big { font-size: 1.9rem; font-weight: 900; line-height: 1; }
        .sk-big small { font-size: var(--fs-sm); font-weight: 700; color: #64748b; margin-left: 0.2rem; }
        .sk-days { font-size: var(--fs-md); font-weight: 700; color: #334155; }
        .sk-gauge { display: block; height: 6px; border-radius: 3px; background: #e2e8f0; overflow: hidden; }
        .sk-gauge i { display: block; height: 6px; border-radius: 3px; }
        .sk-g-order, .sk-g-recount { background: #dc2626; }
        .sk-g-soon { background: #d97706; }
        .sk-g-ok { background: #16a34a; }
        .sk-g-unknown { background: #94a3b8; }
        .sk-incoming { font-size: var(--fs-sm); font-weight: 700; color: #1d4ed8; }
        .sk-more { display: flex; flex-direction: column; gap: 0.4rem; }
        .sk-more button { min-height: 48px; border: 1px dashed #94a3b8; border-radius: 14px; background: #fff; font-size: var(--fs-md); font-weight: 700; color: #334155; cursor: pointer; }
        .sk-more p { margin: 0; font-size: var(--fs-sm); color: #64748b; line-height: 1.6; padding: 0 0.3rem; }
        .sk-details { background: #fff; border: 1px solid var(--border); border-radius: 14px; padding: 0 0.9rem 0.6rem; }
        .sk-details > summary { cursor: pointer; min-height: 48px; display: flex; align-items: center; font-size: var(--fs-md); font-weight: 800; }
        .sk-unlinked { margin: 0 0 0.5rem; display: flex; gap: 0.4rem; align-items: flex-start; font-size: var(--fs-sm); color: #92400e; line-height: 1.5; }
        .sk-dock { position: sticky; bottom: calc(56px + env(safe-area-inset-bottom, 0px) + 0.5rem); z-index: 20; display: flex; gap: 0.5rem; padding: 0.5rem; border: 1px solid var(--border); border-radius: 16px; background: rgba(255, 255, 255, 0.97); box-shadow: 0 4px 16px rgba(15, 23, 42, 0.12); }
        .sk-dock-btn { flex: 1; min-height: var(--cta-h); font-size: var(--fs-md); font-weight: 800; }
        @media (min-width: 769px) {
          .sk-root { max-width: 56rem; }
          .sk-banners { order: 0; }
          .sk-dock { order: 1; position: static; box-shadow: none; padding: 0; border: 0; background: none; justify-content: flex-start; }
          .sk-dock-btn { flex: none; min-width: 10rem; }
          .sk-list { order: 2; grid-template-columns: repeat(auto-fill, minmax(17rem, 1fr)); }
          .sk-more { order: 3; }
          .sk-details { order: 4; }
          .sk-b-btn { width: auto; align-self: flex-start; min-width: 12rem; }
        }
      `}</style>
    </div>
  );
}
