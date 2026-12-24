'use client';
import { useState } from 'react';
import { ListRestart, Printer } from 'lucide-react';
import { STALL_FIXES, STALL_LIGHTS, type StallFix, type StallLight } from '@/lib/labels/batch';
import { formatSentTime } from '@/lib/dispatch-log';
import { getLastBatch, resumeBatchPrint, saveStallCause, type BatchLabelPayload, type LastBatch } from '../labels/actions';
import { Sheet } from '../stock/sheet';

// 라벨 일괄 출력이 중간에 멈췄을 때: 마지막으로 나온 라벨을 고르면 그다음 라벨부터 한꺼번에 다시 낸다(결정: docs/decisions/2026-12-24-label-resume-print.md).
// 출력을 먼저 보내고, 프린터가 도는 동안 불빛과 조치를 묻는다(바쁜 새벽에 질문이 출력을 막지 않게).
type Step = { kind: 'closed' } | { kind: 'loading' } | { kind: 'pick'; batch: LastBatch | null } | { kind: 'cause'; batchId: string; count: number };

export function ResumePrint({ orderDate, disabled, onPrint }: { orderDate: string; disabled: boolean; onPrint: (payload: BatchLabelPayload) => void }) {
  const [step, setStep] = useState<Step>({ kind: 'closed' });
  const [printed, setPrinted] = useState<number | null>(null); // 앞에서부터 나온 장수. null = 아직 안 고름
  const [light, setLight] = useState<StallLight | null>(null);
  const [fixes, setFixes] = useState<StallFix[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const close = () => setStep({ kind: 'closed' });

  const open = async () => {
    setStep({ kind: 'loading' });
    setPrinted(null);
    setLight(null);
    setFixes([]);
    setError(null);
    try {
      const result = await getLastBatch(orderDate);
      if (result.error) setError(result.error);
      setStep({ kind: 'pick', batch: result.batch });
    } catch {
      setError('기록을 불러오지 못했습니다. 연결을 확인하고 다시 열어 주세요.');
      setStep({ kind: 'pick', batch: null });
    }
  };

  const resume = async (batch: LastBatch) => {
    if (printed === null || busy) return;
    setBusy(true);
    setError(null);
    try {
      const payload = await resumeBatchPrint({ batchId: batch.id, printed });
      if (payload.error) return setError(payload.error);
      onPrint(payload);
      if (payload.batchId) setStep({ kind: 'cause', batchId: payload.batchId, count: payload.labels.length });
      else close();
    } catch {
      setError('라벨을 준비하지 못했습니다. 연결을 확인하고 다시 눌러 주세요.');
    } finally {
      setBusy(false);
    }
  };

  const saveCause = async (batchId: string) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await saveStallCause({ batchId, light, fixes });
      if (result.error) return setError(result.error);
      close();
    } catch {
      setError('기록을 저장하지 못했습니다. 다시 눌러 주세요.');
    } finally {
      setBusy(false);
    }
  };

  const toggleFix = (key: StallFix) => setFixes((prev) => (prev.includes(key) ? prev.filter((f) => f !== key) : [...prev, key]));

  const batch = step.kind === 'pick' ? step.batch : null;
  const total = batch?.items.length ?? 0;
  const left = printed === null ? null : total - printed;

  return (
    <>
      <button type="button" className="ak-btn" disabled={disabled} onClick={() => void open()} title="일괄 출력이 중간에 멈췄을 때, 나오지 않은 라벨만 한꺼번에 다시 출력합니다">
        <ListRestart size={14} /> 멈춘 곳부터 이어서 출력
      </button>

      {(step.kind === 'loading' || step.kind === 'pick') && (
        <Sheet
          title="멈춘 곳부터 이어서 출력"
          onClose={close}
          footer={
            batch && (
              <button type="button" className="ak-btn ak-btn-primary rp-cta" disabled={busy || !left} onClick={() => void resume(batch)}>
                <Printer size={18} /> {busy ? '준비 중…' : left === null ? '마지막으로 나온 라벨을 골라 주세요' : left === 0 ? '라벨이 모두 나왔습니다' : `${printed === 0 ? '처음부터' : '나머지'} ${left}장 출력`}
              </button>
            )
          }
        >
          {error && <p className="ak-error" role="alert">{error}</p>}
          {step.kind === 'loading' && <p className="ak-muted">불러오는 중…</p>}
          {step.kind === 'pick' && !batch && !error && <p className="ak-muted">이 날짜에는 일괄 출력한 기록이 없습니다.</p>}
          {batch && (
            <>
              <ol className="rp-steps">
                <li>컴퓨터 화면 아래 <b>프린터 아이콘</b>에서 남은 인쇄 이력을 지우세요. 남아 있으면 라벨이 두 번 나옵니다.</li>
                <li><b>{formatSentTime(batch.createdAt)}</b>에 보낸 라벨 {total}장 중 <b>마지막으로 제대로 나온 라벨</b>을 누르세요.</li>
              </ol>
              <div className="rp-list" role="radiogroup" aria-label="마지막으로 나온 라벨">
                <button type="button" role="radio" aria-checked={printed === 0} className={`rp-row ${printed === 0 ? 'rp-on' : ''}`} onClick={() => setPrinted(0)}>
                  <span className="rp-name">한 장도 안 나왔어요 (처음부터 다시 출력)</span>
                </button>
                {batch.items.map((item, i) => {
                  const n = i + 1;
                  const state = printed === null ? '' : n === printed ? 'rp-on' : n < printed ? 'rp-done' : '';
                  return (
                    <button key={n} type="button" role="radio" aria-checked={printed === n} className={`rp-row ${state}`} onClick={() => setPrinted(n)}>
                      <span className="rp-no">{n}</span>
                      <span className="rp-name">{item.business} #{item.seq}</span>
                      <span className="rp-terminal">{printed === n ? '여기까지 나옴' : item.terminal}</span>
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </Sheet>
      )}

      {step.kind === 'cause' && (
        <Sheet
          title={`라벨 ${step.count}장을 프린터로 보냈습니다`}
          onClose={close}
          footer={
            <button type="button" className="ak-btn ak-btn-primary rp-cta" disabled={busy || (!light && fixes.length === 0)} onClick={() => void saveCause(step.batchId)}>
              {busy ? '저장 중…' : '기록하기'}
            </button>
          }
        >
          {error && <p className="ak-error" role="alert">{error}</p>}
          <p className="rp-lead">왜 멈췄는지 찾을 수 있게 두 가지만 눌러 주세요.</p>
          <div className="rp-q" role="radiogroup" aria-label="멈췄을 때 프린터 불빛">
            <strong>멈췄을 때 프린터 불빛은?</strong>
            <div className="rp-chips">
              {STALL_LIGHTS.map((l) => (
                <button key={l.key} type="button" role="radio" aria-checked={light === l.key} className={`rp-chip ${light === l.key ? 'rp-chip-on' : ''}`} onClick={() => setLight(l.key)}>{l.label}</button>
              ))}
            </div>
          </div>
          <div className="rp-q" role="group" aria-label="다시 나오게 하려고 한 일">
            <strong>다시 나오게 하려고 무엇을 했나요? <span className="ak-muted">(여러 개 선택)</span></strong>
            <div className="rp-chips">
              {STALL_FIXES.map((f) => (
                <button key={f.key} type="button" aria-pressed={fixes.includes(f.key)} className={`rp-chip ${fixes.includes(f.key) ? 'rp-chip-on' : ''}`} onClick={() => toggleFix(f.key)}>{f.label}</button>
              ))}
            </div>
          </div>
        </Sheet>
      )}

      <style>{`
        .rp-steps { list-style: decimal; margin: 0; padding-left: 1.3rem; display: flex; flex-direction: column; gap: 0.3rem; font-size: var(--fs-md); line-height: 1.5; }
        .rp-list { display: flex; flex-direction: column; border: 1px solid var(--border); border-radius: var(--radius-lg); overflow-y: auto; min-height: 0; max-height: 46dvh; }
        .rp-row { display: flex; flex-wrap: wrap; align-content: center; align-items: baseline; gap: 0.6rem; flex-shrink: 0; width: 100%; min-height: 44px; padding: 0.6rem 0.8rem; border: 0; border-bottom: 1px solid var(--border); background: #fff; color: #0f172a; font-size: var(--fs-md); text-align: left; cursor: pointer; }
        .rp-row:last-child { border-bottom: 0; }
        .rp-no { width: 1.8rem; flex-shrink: 0; text-align: right; color: #64748b; font-variant-numeric: tabular-nums; }
        .rp-name { flex: 1; min-width: 0; font-weight: 700; overflow-wrap: anywhere; }
        .rp-terminal { flex-shrink: 0; color: #64748b; }
        .rp-done { background: #f1f5f9; color: #64748b; }
        .rp-on, .rp-on .rp-no, .rp-on .rp-terminal { background: var(--primary); color: #fff; }
        .rp-cta { width: 100%; min-height: var(--cta-h, 48px); justify-content: center; font-size: var(--fs-md); }
        .rp-lead { margin: 0; font-size: var(--fs-md); }
        .rp-q { display: flex; flex-direction: column; gap: 0.5rem; font-size: var(--fs-md); }
        .rp-chips { display: flex; flex-wrap: wrap; gap: 0.5rem; }
        .rp-chip { min-height: 44px; padding: 0 1rem; border: 1px solid #cbd5e1; border-radius: 999px; background: #fff; color: #0f172a; font-size: var(--fs-md); cursor: pointer; }
        .rp-chip-on { background: var(--primary); border-color: var(--primary); color: #fff; font-weight: 700; }
      `}</style>
    </>
  );
}
