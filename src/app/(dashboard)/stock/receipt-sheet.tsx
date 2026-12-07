'use client';
import { useState } from 'react';
import Link from 'next/link';
import type { StockRow } from '@/lib/stock/overview';
import { saveStockReceipts } from './actions';
import { Sheet } from './sheet';
import { Stepper } from './stepper';

// 도착 확인(입고 기록). 발주해 둔 박스가 발주한 묶음 수로 채워져 있어서 보통은 [도착했어요] 한 번이면 된다. 일부만 왔으면 −/+로 맞춘다.
// 발주하지 않은 박스가 들어온 경우만 아래 "발주하지 않은 박스"를 펼친다. 기록한 직후에는 화면 위의 "되돌리기"로 취소할 수 있다.
export function ReceiptSheet({ rows, onClose, onRecorded }: { rows: StockRow[]; onClose: () => void; onRecorded: (ids: string[], message: string) => void }) {
  const receivable = rows.filter((r) => r.box.isActive && r.box.bundleSize !== null);
  const waiting = receivable.filter((r) => r.incoming > 0);
  const others = receivable.filter((r) => r.incoming <= 0);
  const noSize = rows.filter((r) => r.box.isActive && r.box.bundleSize === null && r.count !== null);
  const [bundles, setBundles] = useState<Record<string, number>>(() => Object.fromEntries(waiting.map((r) => [r.box.id, Math.ceil(r.incoming / (r.box.bundleSize as number))])));
  const [showOthers, setShowOthers] = useState(waiting.length === 0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const visible = [...waiting, ...(showOthers ? others : [])];
  const entries = visible.flatMap((r) => ((bundles[r.box.id] ?? 0) > 0 ? [{ boxId: r.box.id, bundles: bundles[r.box.id] }] : []));

  const submit = async () => {
    if (busy || entries.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const result = await saveStockReceipts({ entries });
      if (result.error) setError(result.error);
      else onRecorded(result.ids, `${entries.length}종류 도착을 기록했어요.`);
    } catch {
      setError('저장하지 못했어요. 연결을 확인하고 다시 눌러 주세요. 입력한 값은 그대로 있어요.');
    } finally {
      setBusy(false);
    }
  };

  const row = (r: StockRow) => (
    <div key={r.box.id} className="rs-row">
      <div className="rs-top">
        <b>{r.box.name}</b>
        <span className="rs-sub">{r.incoming > 0 ? `발주한 ${r.incoming}장` : '발주 없음'}</span>
      </div>
      <div className="rs-ctl">
        <Stepper value={bundles[r.box.id] ?? 0} name={r.box.name} onChange={(n) => setBundles({ ...bundles, [r.box.id]: n })} />
        <span className="rs-sheets">{(bundles[r.box.id] ?? 0) * (r.box.bundleSize as number)}장</span>
      </div>
    </div>
  );

  return (
    <Sheet
      title="도착 확인"
      onClose={onClose}
      footer={
        <>
          {error && <p className="ak-error" role="alert">{error}</p>}
          <button type="button" className="ak-btn ak-btn-primary rs-cta" onClick={() => void submit()} disabled={busy || entries.length === 0}>{busy ? '저장 중…' : '도착했어요'}</button>
        </>
      }
    >
      {waiting.length > 0 ? <p className="rs-help">발주한 박스예요. 다 왔으면 그대로 누르고, 일부만 왔으면 묶음 수를 맞춰 주세요.</p> : <p className="rs-help">도착을 기다리는 발주가 없어요.</p>}
      {noSize.length > 0 && (
        <p className="rs-warn">
          {noSize.map((r) => r.box.name).join(', ')}: 묶음당 장수가 없어서 기록할 수 없어요. <Link href="/boxes">박스 관리</Link>에서 입력해 주세요.
        </p>
      )}
      <div className="rs-rows">{visible.map(row)}</div>
      {!showOthers && others.length > 0 && <button type="button" className="rs-more" onClick={() => setShowOthers(true)}>발주하지 않은 박스가 왔어요 ({others.length}종)</button>}
      <style>{`
        .rs-help { margin: 0; font-size: var(--fs-sm); color: #475569; }
        .rs-warn { margin: 0; padding: 0.55rem 0.75rem; border-radius: 12px; background: #fffbeb; border: 1px solid #fcd34d; color: #78350f; font-size: var(--fs-sm); line-height: 1.5; }
        .rs-warn a { font-weight: 800; text-decoration: underline; }
        .rs-rows { display: flex; flex-direction: column; gap: 0.6rem; }
        .rs-row { border: 1px solid var(--border); border-radius: 14px; padding: 0.7rem 0.8rem; display: flex; flex-direction: column; gap: 0.45rem; }
        .rs-top { display: flex; align-items: baseline; justify-content: space-between; gap: 0.5rem; font-size: var(--fs-md); }
        .rs-sub { font-size: var(--fs-sm); color: #64748b; }
        .rs-ctl { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; }
        .rs-sheets { font-size: var(--fs-sm); font-weight: 800; color: #475569; }
        .rs-more { min-height: 48px; border: 1px dashed #94a3b8; border-radius: 14px; background: #fff; font-size: var(--fs-md); font-weight: 700; color: #334155; cursor: pointer; }
        .rs-cta { min-height: var(--cta-h); font-size: var(--fs-md); }
      `}</style>
    </Sheet>
  );
}
