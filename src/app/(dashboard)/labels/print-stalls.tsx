import { MigrationNotice } from '@/components/migration-notice';
import { migrationsFor } from '@/lib/supabase/missing-table';
import { stockTimeText } from '@/lib/stock/events';
import { fixLabels, lightLabel, type StallRecord } from '@/lib/labels/batch';
import { STALL_WINDOW_DAYS } from '@/lib/labels/server';

// 라벨 설정 화면의 "출력 멈춤 기록": 이어서 출력을 쓴 때마다 한 줄이다. 어디서 멈췄고 불빛·조치가 무엇이었는지 현장 밖에서 본다.
export function PrintStalls({ batches, stalls, missing }: { batches: number; stalls: StallRecord[]; missing: string | null }) {
  if (missing) return <MigrationNotice feature="출력 멈춤 기록" migrations={migrationsFor([missing])} />;
  return (
    <>
      <h3>출력 멈춤 기록</h3>
      <p className="ak-muted">최근 {STALL_WINDOW_DAYS}일: 일괄 출력 {batches}번, 멈춤 {stalls.length}번. 박스 할당 화면에서 &quot;멈춘 곳부터 이어서 출력&quot;을 쓸 때마다 기록됩니다.</p>
      {stalls.length > 0 && (
        <ul className="ps-list">
          {stalls.map((s) => (
            <li key={s.id}>
              <b>{stockTimeText(s.sentAt)} · {s.sentCount}장 중 {s.stalledAfter}장 나오고 멈춤</b>
              <span>불빛: {lightLabel(s.light)}</span>
              <span>조치: {fixLabels(s.fixes)}</span>
              <span>이어서 출력: {stockTimeText(s.resumedAt)}</span>
            </li>
          ))}
        </ul>
      )}
      <style>{`
        .ps-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; max-height: 20rem; overflow-y: auto; }
        .ps-list li { display: flex; flex-direction: column; gap: 0.15rem; padding: 0.6rem 0; border-top: 1px solid var(--border); font-size: var(--fs-sm); }
      `}</style>
    </>
  );
}
