'use client';
import '@/components/admin/admin.css';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { Scale } from 'lucide-react';
import { AdminHeader } from '@/components/admin/admin-kit';
import { Segmented } from '@/components/segmented';
import { useCan } from '@/components/permissions-context';
import { drawFishLabel, loadLabelFont } from '@/lib/weighing/label-canvas';
import {
  DEFAULT_WEIGH_LABEL,
  DPI_CHOICES,
  ROW_NAMES,
  SIZE_STEP_NAMES,
  SIZE_STEPS,
  normalizeWeighLabel,
  type LabelAlign,
  type RowKind,
  type SizeStep,
  type WeighLabelSettings,
} from '@/lib/weighing/label-settings';
import { labelPixelSize } from '@/lib/weighing/tspl';
import { saveWeighLabel } from './actions';

const SAMPLE = { product: '활전갱이', weightG: 1872 };
const SAMPLE_TEXT = '활전갱이 1,872g 측정';

type NumKey = 'widthMm' | 'heightMm' | 'gapMm' | 'marginMm';
const SHOW_KEY: Record<RowKind, 'showProduct' | 'showWeight' | 'showTime'> = { product: 'showProduct', weight: 'showWeight', time: 'showTime' };
const SIZE_KEY: Record<RowKind, 'productSize' | 'weightSize' | 'timeSize'> = { product: 'productSize', weight: 'weightSize', time: 'timeSize' };
const ROWS: RowKind[] = ['product', 'weight', 'time'];

// 생선 라벨(상품·무게·측정일시) 설정. 박스 송장 라벨처럼 자유 배치는 하지 않고, 크기·보일 항목·글자 크기·정렬·여백만 정한다.
// 미리보기는 패드 출력과 같은 그리기 함수(drawFishLabel)로 그려서, 화면에서 본 그대로 찍힌다.
export function WeighLabelSettingsView({ initial, tabs }: { initial: WeighLabelSettings; tabs: React.ReactNode }) {
  const canEdit = useCan()('labels:edit');
  const [saved, setSaved] = useState(initial);
  const [draft, setDraft] = useState(initial);
  // 숫자 칸은 입력 중에는 글자 그대로 들고 있다가(예: "1"→"10"), 칸을 떠날 때 범위 안으로 바로잡는다. 미리보기는 바로잡은 값으로 그린다.
  const [typed, setTyped] = useState<Record<NumKey, string>>({
    widthMm: String(initial.widthMm),
    heightMm: String(initial.heightMm),
    gapMm: String(initial.gapMm),
    marginMm: String(initial.marginMm),
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const settings = normalizeWeighLabel({ ...draft, widthMm: typed.widthMm, heightMm: typed.heightMm, gapMm: typed.gapMm, marginMm: typed.marginMm });
  const dirty = JSON.stringify(settings) !== JSON.stringify(saved);
  const { width, height } = labelPixelSize(settings);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      await loadLabelFont(SAMPLE_TEXT);
      if (cancelled || !canvasRef.current) return;
      drawFishLabel(canvasRef.current, normalizeWeighLabel(JSON.parse(JSON.stringify(settings))), { ...SAMPLE, measuredAt: new Date() });
    })();
    return () => {
      cancelled = true;
    };
    // settings는 매 렌더 새로 만들어지므로 값이 같은지(JSON)로 다시 그릴 때를 정한다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(settings)]);

  const patch = (p: Partial<WeighLabelSettings>) => {
    setDraft((d) => ({ ...d, ...p }));
    setNotice(null);
    setError(null);
  };
  const setNumber = (key: NumKey, value: string) => {
    setTyped((t) => ({ ...t, [key]: value }));
    setNotice(null);
    setError(null);
  };
  const settleNumber = (key: NumKey) => setTyped((t) => ({ ...t, [key]: String(settings[key]) }));

  const reset = () => {
    setDraft(DEFAULT_WEIGH_LABEL);
    setTyped({ widthMm: String(DEFAULT_WEIGH_LABEL.widthMm), heightMm: String(DEFAULT_WEIGH_LABEL.heightMm), gapMm: String(DEFAULT_WEIGH_LABEL.gapMm), marginMm: String(DEFAULT_WEIGH_LABEL.marginMm) });
    setNotice(null);
    setError(null);
  };

  const save = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    const result = await saveWeighLabel(settings);
    setBusy(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    setSaved(result.settings);
    setDraft(result.settings);
    setNotice('저장했습니다');
  };

  const numField = (key: NumKey, label: string, step: number) => (
    <label className="wl-field">
      <span>{label}</span>
      <input
        className="ak-input"
        type="number"
        inputMode="decimal"
        step={step}
        value={typed[key]}
        disabled={!canEdit || busy}
        onChange={(e) => setNumber(key, e.target.value)}
        onBlur={() => settleNumber(key)}
      />
    </label>
  );

  return (
    <div className="lb-root">
      <AdminHeader icon={<Scale size={20} />} title="라벨 설정" sub="계량대 패드에서 생선에 붙이는 라벨의 크기와 글자를 정합니다. 박스 송장 라벨과는 별개이고, 프린터도 따로 씁니다." />
      {tabs}

      <div className="wl-grid">
        <div className="wl-form">
          <section className="wl-card">
            <h2>라벨 크기</h2>
            <div className="wl-row">
              {numField('widthMm', '가로 (mm)', 1)}
              {numField('heightMm', '세로 (mm)', 1)}
              <label className="wl-field">
                <span>해상도</span>
                <select className="ak-select" value={settings.dpi} disabled={!canEdit || busy} onChange={(e) => patch({ dpi: Number(e.target.value) })}>
                  {DPI_CHOICES.map((d) => (
                    <option key={d} value={d}>
                      {d} dpi
                    </option>
                  ))}
                </select>
              </label>
              {numField('gapMm', '라벨 사이 간격 (mm)', 1)}
            </div>
            <p className="ak-muted wl-hint">XP-D4604B 기본값은 100×50mm, 203dpi입니다. 롤 포장이나 프린터 설정 라벨에 적힌 값을 넣으세요.</p>
          </section>

          <section className="wl-card">
            <h2>보일 항목과 글자 크기</h2>
            {ROWS.map((kind) => (
              <div className="wl-item" key={kind}>
                <label className="wl-check">
                  <input type="checkbox" checked={settings[SHOW_KEY[kind]]} disabled={!canEdit || busy} onChange={(e) => patch({ [SHOW_KEY[kind]]: e.target.checked })} />
                  <span>{ROW_NAMES[kind]}</span>
                </label>
                <Segmented<SizeStep>
                  label={`${ROW_NAMES[kind]} 글자 크기`}
                  value={settings[SIZE_KEY[kind]]}
                  items={SIZE_STEPS.map((s) => ({ key: s, label: SIZE_STEP_NAMES[s] }))}
                  onSelect={(s) => canEdit && !busy && patch({ [SIZE_KEY[kind]]: s })}
                />
              </div>
            ))}
            <p className="ak-muted wl-hint">글자가 많아 라벨 높이를 넘으면 모든 글자가 같은 비율로 줄어듭니다. 하나도 안 보이게 할 수는 없습니다.</p>
          </section>

          <section className="wl-card">
            <h2>위치</h2>
            <div className="wl-row">
              <div className="wl-field">
                <span>정렬</span>
                <Segmented<LabelAlign>
                  label="글자 정렬"
                  value={settings.align}
                  items={[
                    { key: 'left', label: '왼쪽' },
                    { key: 'center', label: '가운데' },
                  ]}
                  onSelect={(a) => canEdit && !busy && patch({ align: a })}
                />
              </div>
              {numField('marginMm', '안쪽 여백 (mm)', 0.5)}
            </div>
            <label className="wl-check">
              <input type="checkbox" checked={settings.border} disabled={!canEdit || busy} onChange={(e) => patch({ border: e.target.checked })} />
              <span>테두리 선 그리기 (여백은 2mm 이상으로 자동 조정)</span>
            </label>
            <p className="ak-muted wl-hint">라벨지를 받치는 가이드가 없어 글자가 한쪽으로 밀려 찍히면 안쪽 여백을 늘려 보세요.</p>
          </section>

          <section className="wl-card">
            <h2>출력 보정</h2>
            <label className="wl-check">
              <input type="checkbox" checked={settings.invert} disabled={!canEdit || busy} onChange={(e) => patch({ invert: e.target.checked })} />
              <span>검정과 흰색이 반대로 찍혀요 (검은 바탕에 흰 글자로 나올 때)</span>
            </label>
            <label className="wl-check">
              <input type="checkbox" checked={settings.flip} disabled={!canEdit || busy} onChange={(e) => patch({ flip: e.target.checked })} />
              <span>라벨이 거꾸로 나와요</span>
            </label>
            <p className="ak-muted wl-hint">XP-D4604B는 기본값 그대로 정상 출력되는 것을 확인했습니다(2026-12-18).</p>
          </section>

          <div className="wl-actions">
            <button className="ak-btn ak-btn-primary" onClick={save} disabled={!canEdit || busy || !dirty}>
              {busy ? '저장 중…' : '저장'}
            </button>
            <button className="ak-btn" onClick={reset} disabled={!canEdit || busy}>
              기본값으로
            </button>
            {!canEdit && <span className="ak-muted">저장 권한이 없어 볼 수만 있습니다.</span>}
            {dirty && !busy && canEdit && <span className="ak-muted">저장하지 않은 변경이 있습니다.</span>}
            {notice && <span className="wl-ok">{notice}</span>}
            {error && <span className="wl-bad">{error}</span>}
          </div>
        </div>

        <aside className="wl-preview">
          <section className="wl-card">
            <h2>미리보기</h2>
            <div className="wl-canvas-wrap">
              <canvas ref={canvasRef} className="wl-canvas" style={{ aspectRatio: `${width} / ${height}` }} />
            </div>
            <p className="ak-muted wl-hint">
              실제 출력과 같은 그림입니다({width}×{height}점, 예시: 활전갱이 1,872g). 실제 인쇄 모양은 프린터로 확인하세요.
            </p>
          </section>
          <p className="ak-muted wl-hint">
            저장하면 계량 화면에서 나오는 라벨에 적용됩니다(열어 둔 계량 화면은 새로고침해야 합니다). 모양은 <Link href="/weighing/device-test">계량 &gt; 프린터·저울 시험</Link>에서 미리 뽑아 볼 수 있습니다.
          </p>
        </aside>
      </div>

      <style>{`
        .wl-grid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 26rem); gap: var(--space-block, 1rem); align-items: start; }
        .wl-form { display: flex; flex-direction: column; gap: var(--space-block, 1rem); }
        .wl-preview { position: sticky; top: 1rem; display: flex; flex-direction: column; gap: 0.75rem; }
        .wl-card { background: #fff; border: 1px solid var(--border, #e5e7eb); border-radius: var(--radius-lg, 12px); box-shadow: var(--shadow-sm, 0 1px 2px rgba(0,0,0,.05)); padding: var(--space-card, 1rem); display: flex; flex-direction: column; gap: var(--space-inner, 0.75rem); }
        .wl-card h2 { margin: 0; font-size: var(--fs-lg, 1rem); font-weight: 800; }
        .wl-row { display: flex; flex-wrap: wrap; gap: 0.75rem 1rem; align-items: flex-end; }
        .wl-field { display: flex; flex-direction: column; gap: 0.3rem; font-size: var(--fs-sm); font-weight: 700; color: var(--muted-foreground); }
        .wl-field .ak-input { width: 7.5rem; }
        .wl-item { display: flex; align-items: center; justify-content: space-between; gap: 1rem; flex-wrap: wrap; }
        .wl-check { display: flex; align-items: center; gap: 0.5rem; font-size: var(--fs-md); font-weight: 700; cursor: pointer; }
        .wl-check input { width: 1.1rem; height: 1.1rem; }
        .wl-hint { margin: 0; font-size: var(--fs-sm); line-height: 1.5; }
        .wl-actions { display: flex; align-items: center; gap: 0.75rem; flex-wrap: wrap; }
        .wl-ok { font-size: var(--fs-sm); font-weight: 800; color: #166534; }
        .wl-bad { font-size: var(--fs-sm); font-weight: 800; color: #b91c1c; }
        .wl-canvas-wrap { border: 1px dashed var(--border, #d1d5db); border-radius: 8px; padding: 0.5rem; background: #f8fafc; }
        .wl-canvas { display: block; width: 100%; height: auto; background: #fff; box-shadow: 0 1px 3px rgba(0,0,0,.15); }
        @media (max-width: 900px) { .wl-grid { grid-template-columns: minmax(0, 1fr); } .wl-preview { position: static; order: -1; } }
      `}</style>
    </div>
  );
}
