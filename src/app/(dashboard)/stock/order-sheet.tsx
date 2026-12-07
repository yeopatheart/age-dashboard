'use client';
import { useState } from 'react';
import Link from 'next/link';
import { buildStockOrderMessage } from '@/lib/stock/order-message';
import type { StockRow } from '@/lib/stock/overview';
import { suggestOrder } from '@/lib/stock/trade';
import { useShareText } from '@/lib/use-share-text';
import { saveStockOrders } from './actions';
import { Sheet } from './sheet';
import { Stepper } from './stepper';

// 발주하기(결정: docs/decisions/2026-12-05-box-stock-mobile.md). 부족한 박스만 추천 묶음 수로 채워져 있고 −/+로 조절한다. 더 필요하면 "더 필요해요"로 추가 수량(장)을 넣으면 묶음 수가 다시 계산된다.
// 문자를 복사하거나 공유하면 바로 발주로 기록한다(공유 창을 닫았거나 복사가 안 됐으면 기록하지 않는다). 기록한 직후에는 화면 위의 "되돌리기"로 취소할 수 있다.
const whole = (raw: string | undefined): number => {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
};

export function OrderSheet({ rows, targetDays, companyName, onClose, onRecorded }: { rows: StockRow[]; targetDays: number; companyName: string; onClose: () => void; onRecorded: (ids: string[], message: string) => void }) {
  const orderable = rows.filter((r) => r.box.isActive && r.box.bundleSize !== null);
  // 묶음당 장수가 없어 주문할 수 없는 박스는 센 적 있는 박스만 알린다(센 적 없는 박스까지 알리면 경고가 길어져 정작 중요한 것이 묻힌다).
  const noSize = rows.filter((r) => r.box.isActive && r.box.bundleSize === null && r.count !== null);
  const suggestionOf = (row: StockRow, extra: number) =>
    row.estimate ? suggestOrder({ stock: row.estimate.quantity, incoming: row.incoming, perDay: row.burn?.perDay ?? null, targetDays, extra, bundleSize: row.box.bundleSize }) : null;

  const [needIds] = useState(() => orderable.filter((r) => (suggestionOf(r, 0)?.bundles ?? 0) > 0).map((r) => r.box.id));
  const [showOthers, setShowOthers] = useState(needIds.length === 0); // 부족한 박스가 없으면 처음부터 모든 박스를 보여 준다
  const [extra, setExtra] = useState<Record<string, string>>({});
  const [extraOpen, setExtraOpen] = useState<Record<string, boolean>>({});
  const [edit, setEdit] = useState<Record<string, number>>({}); // 사람이 직접 조절한 묶음 수(추가 수량을 바꾸면 그 박스는 다시 계산한다)
  const [custom, setCustom] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { canShare, copiedKey, copy, share } = useShareText();

  const bundlesOf = (row: StockRow): number => edit[row.box.id] ?? suggestionOf(row, whole(extra[row.box.id]))?.bundles ?? 0;
  const visible = orderable.filter((r) => needIds.includes(r.box.id) || showOthers);
  const picks = visible.flatMap((row) => {
    const bundles = bundlesOf(row);
    return bundles > 0 ? [{ row, bundles }] : [];
  });
  const generated = buildStockOrderMessage(companyName, picks.map(({ row, bundles }) => ({ boxName: row.box.name, bundles, bundleSize: row.box.bundleSize as number })));
  const message = custom ?? generated;
  const hiddenCount = orderable.length - visible.length;

  const record = async (): Promise<boolean> => {
    try {
      const result = await saveStockOrders({ entries: picks.map(({ row, bundles }) => ({ boxId: row.box.id, bundles })) });
      if (result.error) {
        setError(result.error);
        return false;
      }
      onRecorded(result.ids, `${picks.length}종류 발주를 기록했어요. 박스가 오면 도착 확인을 눌러 주세요.`);
      return true;
    } catch {
      setError('발주를 기록하지 못했어요. 연결을 확인하고 다시 눌러 주세요.');
      return false;
    }
  };

  const sendAndRecord = async () => {
    if (busy || picks.length === 0) return;
    setBusy(true);
    setError(null);
    let sent = false;
    if (canShare) {
      const result = await share('order', message);
      sent = result === 'shared' || result === 'copied';
    } else {
      sent = await copy('order', message);
    }
    if (!sent) {
      setError('문자를 복사하거나 공유하지 않아서 발주로 기록하지 않았어요. 문자는 이미 보냈다면 아래 "기록만 하기"를 눌러 주세요.');
      setBusy(false);
      return;
    }
    await record();
    setBusy(false);
  };

  const recordOnly = async () => {
    if (busy || picks.length === 0) return;
    setBusy(true);
    setError(null);
    await record();
    setBusy(false);
  };

  return (
    <Sheet
      title="발주하기"
      onClose={onClose}
      footer={
        <>
          {error && <p className="ak-error" role="alert">{error}</p>}
          <button type="button" className="ak-btn ak-btn-primary os-cta" onClick={() => void sendAndRecord()} disabled={busy || picks.length === 0}>
            {busy ? '처리 중…' : canShare ? '문자 공유하고 발주 기록' : '문자 복사하고 발주 기록'}
          </button>
          <p className="os-note">{picks.length === 0 ? '주문할 박스를 골라 주세요.' : '복사하거나 공유하면 발주로 기록돼요. 기록한 직후에는 되돌릴 수 있어요.'}</p>
          <div className="os-links">
            <button type="button" className="os-link" onClick={() => void copy('order', message)} disabled={picks.length === 0}>{copiedKey === 'order' ? '복사됨' : '기록 없이 문자만 복사'}</button>
            <button type="button" className="os-link" onClick={() => void recordOnly()} disabled={busy || picks.length === 0}>기록만 하기</button>
          </div>
        </>
      }
    >
      {noSize.length > 0 && (
        <p className="os-warn">
          {noSize.map((r) => r.box.name).join(', ')}: 묶음당 장수가 없어서 주문할 수 없어요. <Link href="/boxes">박스 관리</Link>에서 먼저 입력해 주세요.
        </p>
      )}
      {needIds.length > 0 && <p className="os-help">부족한 박스가 채워져 있어요. 묶음 수만 맞춰 주세요. ({targetDays}일치 기준)</p>}
      {visible.length === 0 && <p className="os-help">주문할 수 있는 박스가 없어요. 박스 관리에서 묶음당 장수를 입력해 주세요.</p>}
      <div className="os-rows">
        {visible.map((row) => {
          const id = row.box.id;
          const bundles = bundlesOf(row);
          const suggested = suggestionOf(row, whole(extra[id]));
          return (
            <div key={id} className="os-row">
              <div className="os-top">
                <b>{row.box.name}</b>
                <span className="os-sheets">{bundles * (row.box.bundleSize as number)}장</span>
              </div>
              <p className="os-sub">
                {row.estimate ? `재고 ${row.estimate.quantity}장` : '아직 센 적 없어요'}
                {row.incoming > 0 && ` · 도착 예정 ${row.incoming}장`}
                {suggested && suggested.bundles > 0 && ` · 추천 ${suggested.bundles}묶음`}
              </p>
              <div className="os-ctl">
                <Stepper value={bundles} name={row.box.name} onChange={(n) => { setEdit({ ...edit, [id]: n }); setCustom(null); }} />
                {!extraOpen[id] && <button type="button" className="os-link" onClick={() => setExtraOpen({ ...extraOpen, [id]: true })}>더 필요해요</button>}
              </div>
              {extraOpen[id] && (
                <label className="os-extra">
                  <span>더 필요한 장수</span>
                  <input
                    className="ak-input"
                    type="number"
                    inputMode="numeric"
                    min="0"
                    step="1"
                    placeholder="장"
                    value={extra[id] ?? ''}
                    onChange={(e) => {
                      setExtra({ ...extra, [id]: e.target.value });
                      const { [id]: _drop, ...rest } = edit;
                      void _drop;
                      setEdit(rest);
                      setCustom(null);
                    }}
                  />
                </label>
              )}
            </div>
          );
        })}
      </div>
      {hiddenCount > 0 && !showOthers && (
        <button type="button" className="os-more" onClick={() => setShowOthers(true)}>다른 박스도 주문 ({hiddenCount}종)</button>
      )}
      <details className="os-msg">
        <summary>주문 문자 미리보기</summary>
        <textarea className="ak-input ak-textarea" rows={7} value={message} onChange={(e) => setCustom(e.target.value)} placeholder="주문할 박스를 고르면 문자가 만들어져요." aria-label="주문 문자" />
        <p className="os-help">고쳐서 보내도 돼요.</p>
      </details>
      <style>{`
        .os-help { margin: 0; font-size: var(--fs-sm); color: #475569; }
        .os-warn { margin: 0; padding: 0.55rem 0.75rem; border-radius: 12px; background: #fffbeb; border: 1px solid #fcd34d; color: #78350f; font-size: var(--fs-sm); line-height: 1.5; }
        .os-warn a { font-weight: 800; text-decoration: underline; }
        .os-rows { display: flex; flex-direction: column; gap: 0.6rem; }
        .os-row { border: 1px solid var(--border); border-radius: 14px; padding: 0.7rem 0.8rem; display: flex; flex-direction: column; gap: 0.4rem; }
        .os-top { display: flex; align-items: baseline; justify-content: space-between; gap: 0.5rem; font-size: var(--fs-md); }
        .os-sheets { font-size: var(--fs-sm); font-weight: 800; color: #475569; }
        .os-sub { margin: 0; font-size: var(--fs-sm); color: #64748b; }
        .os-ctl { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; }
        .os-extra { display: flex; align-items: center; justify-content: space-between; gap: 0.6rem; font-size: var(--fs-sm); font-weight: 700; }
        .os-extra input { width: 7rem; min-height: 44px; text-align: right; font-size: var(--input-fs); }
        .os-link { background: none; border: 0; color: #1d4ed8; font-size: var(--fs-sm); font-weight: 700; min-height: 44px; padding: 0 0.3rem; cursor: pointer; text-decoration: underline; }
        .os-link:disabled { color: #94a3b8; text-decoration: none; cursor: not-allowed; }
        .os-more { min-height: 48px; border: 1px dashed #94a3b8; border-radius: 14px; background: #fff; font-size: var(--fs-md); font-weight: 700; color: #334155; cursor: pointer; }
        .os-msg { border: 1px solid var(--border); border-radius: 14px; padding: 0.4rem 0.8rem 0.7rem; display: flex; flex-direction: column; gap: 0.5rem; }
        .os-msg > summary { cursor: pointer; font-size: var(--fs-md); font-weight: 800; min-height: 44px; display: flex; align-items: center; }
        .os-cta { min-height: var(--cta-h); font-size: var(--fs-md); }
        .os-note { margin: 0; text-align: center; font-size: var(--fs-xs); color: #64748b; }
        .os-links { display: flex; justify-content: center; gap: 1.2rem; }
      `}</style>
    </Sheet>
  );
}
