'use client';
import { stockTimeText } from '@/lib/stock/events';
import type { StockRow } from '@/lib/stock/overview';
import type { RowStatus } from '@/lib/stock/status';
import { Sheet } from './sheet';

// 박스 한 종류의 자세한 내용. 홈 카드에는 판단에 필요한 것(상태·장수·일수)만 두고, 계산 근거는 여기서 쉬운 말로 풀어 준다.
const fmt1 = (n: number) => String(Math.round(n * 10) / 10);

export function DetailSheet({ row, status, canEdit, onRecount, onClose }: { row: StockRow; status: RowStatus; canEdit: boolean; onRecount: () => void; onClose: () => void }) {
  const { box, count, estimate, burn, incoming, days } = row;
  return (
    <Sheet
      title={box.name}
      onClose={onClose}
      footer={canEdit && count ? <button type="button" className="ak-btn ds-btn" onClick={onRecount}>이 박스 다시 세기</button> : undefined}
    >
      <dl className="ds-list">
        <div><dt>지금 재고</dt><dd>{estimate ? `${estimate.quantity}장` : '아직 센 적 없어요'}</dd></div>
        {days !== null && <div><dt>남은 일수</dt><dd>약 {fmt1(days)}일치{incoming > 0 ? ' (도착 예정 포함)' : ''}</dd></div>}
        {incoming > 0 && <div><dt>도착 예정</dt><dd>{incoming}장{box.bundleSize ? ` (${fmt1(incoming / box.bundleSize)}묶음)` : ''}</dd></div>}
        <div><dt>하루 평균 사용</dt><dd>{burn ? `${fmt1(burn.perDay)}장 (최근 ${burn.days}영업일 기준${burn.short ? ', 기록이 적어서 정확하지 않을 수 있어요' : ''})` : '사용 기록이 아직 없어요'}</dd></div>
        <div><dt>묶음당 장수</dt><dd>{box.bundleSize ? `${box.bundleSize}장` : '입력 안 됨 (박스 관리에서 입력)'}</dd></div>
      </dl>
      {status.level === 'recount' && <p className="ds-warn">계산한 재고가 0보다 적어요. 도착 기록이 빠졌거나 센 숫자가 틀렸을 수 있어요. 다시 세어 주세요.</p>}
      {count && estimate && (
        <p className="ds-how">
          <b>어떻게 계산했나요?</b> {stockTimeText(count.at)}에 {count.quantity}장을 세었어요({count.todayDeducted ? '저녁, 오늘 다 쓴 뒤' : '아침, 오늘 쓰기 전'}).
          {estimate.received > 0 ? ` 그 뒤 ${estimate.received}장이 도착했고,` : ''}
          {estimate.deducted > 0 ? ` 박스 할당을 제출해서 ${estimate.deducted}장이 빠졌어요.` : ' 아직 박스 할당 제출로 빠진 것은 없어요.'} 그래서 지금 {estimate.quantity}장이에요.
        </p>
      )}
      <style>{`
        .ds-list { margin: 0; display: flex; flex-direction: column; }
        .ds-list > div { display: flex; justify-content: space-between; gap: 1rem; padding: 0.6rem 0; border-top: 1px solid var(--border); font-size: var(--fs-md); }
        .ds-list > div:first-child { border-top: 0; }
        .ds-list dt { color: #64748b; flex: none; }
        .ds-list dd { margin: 0; font-weight: 800; text-align: right; }
        .ds-warn { margin: 0; padding: 0.55rem 0.75rem; border-radius: 12px; background: #fef2f2; border: 1px solid #fca5a5; color: #991b1b; font-size: var(--fs-sm); line-height: 1.5; }
        .ds-how { margin: 0; font-size: var(--fs-sm); color: #475569; line-height: 1.6; }
        .ds-btn { min-height: var(--cta-h); font-size: var(--fs-md); }
      `}</style>
    </Sheet>
  );
}
