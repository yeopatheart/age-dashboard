'use client';
import { useEffect, useState } from 'react';
import { HISTORY_KEEP_DAYS, historyTimeText, itemText, mergeGroupsText, summaryText } from '@/lib/packing/history';
import { getPackingHistory, type PackingHistoryEntry } from './actions';

// 박스 할당 화면의 "이력" 칸(0080, 결정: docs/decisions/2026-12-05-packing-assign-history.md). 접어 두고, 펼칠 때만 이 업체의 최근 3일 이력을 읽는다.
// 제출·삭제 한 번이 한 줄이고, 줄을 누르면 그때의 박스별 상품 배치와 합포장이 펼쳐진다. 읽기 전용이다.
// version이 바뀌면(제출·삭제로 제출 시각이 바뀜) 펼쳐 둔 상태에서 다시 읽는다.
interface Loaded {
  entries: PackingHistoryEntry[];
  migration: string | null;
  error: string | null;
}

export function HistoryPanel({ dailyBusinessId, version }: { dailyBusinessId: string; version: string }) {
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    (async () => {
      let next: Loaded;
      try {
        next = await getPackingHistory(dailyBusinessId);
      } catch {
        next = { entries: [], migration: null, error: '이력을 읽지 못했습니다. 잠시 뒤 다시 열어 주세요.' };
      }
      if (!cancelled) setLoaded(next);
    })();
    return () => {
      cancelled = true;
    };
  }, [open, dailyBusinessId, version]);

  return (
    <details className="ph-root" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="ph-summary">
        박스 할당 이력 <span className="ph-note">최근 {HISTORY_KEEP_DAYS}일</span>
      </summary>
      <div className="ph-body">
        {loaded === null && <p className="ph-muted">불러오는 중…</p>}
        {loaded?.error && <p className="ph-error">{loaded.error}</p>}
        {loaded?.migration && <p className="ph-muted">이력을 쓰려면 마이그레이션 {loaded.migration}을 먼저 적용해 주세요.</p>}
        {loaded && !loaded.error && !loaded.migration && loaded.entries.length === 0 && (
          <p className="ph-muted">최근 {HISTORY_KEEP_DAYS}일 안의 이력이 없습니다. 이력은 이 기능을 켠 뒤의 제출부터 쌓입니다.</p>
        )}
        {loaded && loaded.entries.length > 0 && (
          <ol className="ph-list">
            {loaded.entries.map((entry) => (
              <li key={entry.id}>
                <details className="ph-entry">
                  <summary>
                    <span className="ph-time">{historyTimeText(entry.at)}</span>
                    <span className={`ph-badge ${entry.event === 'delete' ? 'ph-badge-delete' : ''}`}>{entry.event === 'delete' ? '삭제' : '제출'}</span>
                    <span className="ph-by">{entry.by}</span>
                    <span className="ph-text">{summaryText(entry.event, entry.snapshot)}</span>
                  </summary>
                  <div className="ph-detail">
                    {entry.snapshot.boxes.length === 0 && <p className="ph-muted">박스가 없었습니다.</p>}
                    {entry.snapshot.boxes.map((box, i) => (
                      <p key={i} className="ph-box">
                        <b>{i + 1}번 {box.name}</b>
                        {box.dims && <span className="ph-muted"> ({box.dims}cm)</span>}
                        {box.isMulbong && <span className="ph-tag">물봉</span>}
                        <span className="ph-items">{box.items.length > 0 ? box.items.map(itemText).join(', ') : '빈 박스'}</span>
                      </p>
                    ))}
                    {entry.snapshot.mergeGroups.length > 0 && <p className="ph-box"><b>합포장</b> <span className="ph-items">{mergeGroupsText(entry.snapshot.mergeGroups)}</span></p>}
                  </div>
                </details>
              </li>
            ))}
          </ol>
        )}
      </div>
      <style>{`
        .ph-root { border-top: 1px solid var(--border); padding: 0.5rem 1rem 0.7rem; min-width: 0; }
        .ph-summary { cursor: pointer; font-size: var(--fs-lg); font-weight: 800; }
        .ph-note { font-size: 0.8125rem; font-weight: 700; color: var(--muted-foreground); margin-left: 0.4rem; }
        .ph-body { display: flex; flex-direction: column; gap: 0.4rem; margin-top: 0.5rem; }
        .ph-muted { font-size: var(--fs-sm); color: var(--muted-foreground); margin: 0; }
        .ph-error { font-size: var(--fs-sm); color: #b91c1c; margin: 0; }
        .ph-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0.3rem; }
        .ph-entry { border: 1px solid var(--border); border-radius: 10px; padding: 0.35rem 0.6rem; }
        .ph-entry > summary { cursor: pointer; display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap; font-size: var(--fs-sm); }
        .ph-time { font-weight: 800; font-variant-numeric: tabular-nums; }
        .ph-badge { font-size: var(--fs-xs); font-weight: 800; padding: 0.05rem 0.5rem; border-radius: 999px; background: #ecfdf5; border: 1px solid #6ee7b7; color: #065f46; }
        .ph-badge-delete { background: #fef2f2; border-color: #fca5a5; color: #991b1b; }
        .ph-by { color: var(--muted-foreground); font-weight: 700; }
        .ph-text { font-weight: 700; }
        .ph-detail { display: flex; flex-direction: column; gap: 0.25rem; margin-top: 0.4rem; padding-top: 0.4rem; border-top: 1px dashed var(--border); }
        .ph-box { margin: 0; font-size: var(--fs-sm); display: flex; align-items: baseline; gap: 0.3rem; flex-wrap: wrap; }
        .ph-tag { font-size: var(--fs-xs); font-weight: 800; padding: 0 0.4rem; border-radius: 6px; background: #eff6ff; color: #1d4ed8; }
        .ph-items { color: #334155; }
      `}</style>
    </details>
  );
}
