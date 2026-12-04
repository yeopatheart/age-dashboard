import Link from 'next/link';
import { TriangleAlert } from 'lucide-react';
import type { StockAlert } from '@/lib/stock/alert';

// 박스 할당 화면 맨 위의 박스 부족 알림(결정: docs/decisions/2026-12-05-box-stock-revision.md). 그날 박스 할당을 모두 제출한 뒤에 뜨고,
// 부족한 종류를 발주 완료로 기록하면(도착 예정이 재고 일수에 들어가) 사라진다. 색만으로 알리지 않고 아이콘과 글을 함께 쓴다.
const fmt1 = (n: number) => String(Math.round(n * 10) / 10);

export function StockAlertBanner({ alert, canOrder }: { alert: StockAlert; canOrder: boolean }) {
  return (
    <div className="sa-root" role="status" aria-label="박스 재고 알림">
      <div className="sa-head">
        <TriangleAlert size={18} aria-hidden />
        <strong>{alert.shortages.length > 0 ? '박스가 부족해질 것 같아요. 발주가 필요합니다' : '박스 재고 계산이 어긋났어요'}</strong>
        <span className="sa-spacer" />
        {canOrder && alert.shortages.length > 0 && <Link className="ak-btn ak-btn-primary" href="/stock?panel=order">발주하기</Link>}
        <Link className="ak-btn" href="/stock">박스 재고 보기</Link>
      </div>
      {alert.shortages.length > 0 && (
        <ul className="sa-list">
          {alert.shortages.map((s) => (
            <li key={s.boxName}>
              <b>{s.boxName}</b>: 약 {fmt1(s.days)}일치 <span className="sa-muted">(재고 {s.quantity}장{s.incoming > 0 ? `, 도착 예정 ${s.incoming}장` : ''})</span>
            </li>
          ))}
        </ul>
      )}
      {alert.recount.length > 0 && <p className="sa-note">다시 세어 주세요: {alert.recount.join(', ')} (계산한 재고가 0보다 적어요. 입고 기록이 빠졌을 수 있어요)</p>}
      <p className="sa-note">
        기준: 재고 {alert.threshold}일치 이하{alert.delayed ? ' (토요일에 주문하면 월요일에 도착해서 하루를 더했어요)' : ''}. 17:00 전에 주문하면 다음 날 도착합니다.
      </p>
      <style>{`
        .sa-root { border: 1px solid #fcd34d; background: #fffbeb; color: #78350f; border-radius: var(--radius-lg); padding: var(--space-card); display: flex; flex-direction: column; gap: 0.35rem; font-size: var(--fs-sm); }
        .sa-head { display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap; font-size: var(--fs-md); }
        .sa-spacer { flex: 1; }
        .sa-list { margin: 0; padding-left: 1.2rem; display: flex; flex-direction: column; gap: 0.15rem; }
        .sa-muted { color: #92400e; }
        .sa-note { margin: 0; color: #92400e; }
        .sa-head a { text-decoration: none; display: inline-flex; align-items: center; min-height: var(--ctl-h); }
      `}</style>
    </div>
  );
}
