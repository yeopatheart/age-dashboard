import type { ReactNode } from 'react';
import { formatWon } from '@/lib/money';

// 정산 화면의 구역 카드와 맨 위 요약 띠. 화면은 위에서 아래로 ① 판매·배송비 → ② 매입 → ③ 손익·지급 순서로 읽고,
// 구역마다 색(판매 파랑 · 매입 주황 · 손익/지급 초록)과 번호 배지, 그 구역의 합계를 제목 줄 오른쪽에 둔다. 모양은 admin.css의 .st-card-*, .st-tile-*.

export type Tone = 'sales' | 'purchase' | 'report';

// 매입 장부가 올려 보내는 합계(요약 띠에 보인다)
export interface LedgerSummary {
  purchaseTotal: number;
  profitTotal: number;
  unpaidTotal: number;
}

export function SettlementCard({ n, tone, title, lead, total, children }: { n: number; tone: Tone; title: string; lead?: ReactNode; total?: ReactNode; children: ReactNode }) {
  return (
    <section className={`st-card st-card-${tone}`} aria-label={title}>
      <header className="st-card-head">
        <span className="st-card-badge" aria-hidden="true">{n}</span>
        <h2 className="st-card-title">{title}</h2>
        {lead && <span className="st-card-lead">{lead}</span>}
        <span className="ak-spacer" />
        {total}
      </header>
      <div className="st-card-body">{children}</div>
    </section>
  );
}

export function CardTotal({ label, value, danger }: { label: string; value: string; danger?: boolean }) {
  return (
    <span className="st-card-total">
      <span className="st-card-total-label">{label}</span>
      <strong className={danger ? 'is-negative' : undefined}>{value}</strong>
    </span>
  );
}

export function SummaryStrip({ sales, goods, shipping, ledger }: { sales: number; goods: number; shipping: number | null; ledger: LedgerSummary | null | undefined }) {
  const won = (n: number | undefined) => (n === undefined ? '–' : `${formatWon(n)}원`);
  return (
    <div className="st-summary" role="group" aria-label="오늘 정산 요약">
      <div className="st-tile st-tile-sales">
        <span className="st-tile-label">판매 합계</span>
        <strong className="st-tile-value">{won(sales)}</strong>
        <span className="st-tile-sub">상품 {formatWon(goods)}{shipping !== null ? ` + 배송비 ${formatWon(shipping)}` : ''}</span>
      </div>
      {ledger !== undefined && (
        <>
          <div className="st-tile st-tile-purchase">
            <span className="st-tile-label">매입 합계</span>
            <strong className="st-tile-value">{won(ledger?.purchaseTotal)}</strong>
          </div>
          <div className="st-tile st-tile-profit">
            <span className="st-tile-label">수익</span>
            <strong className={`st-tile-value${ledger && ledger.profitTotal < 0 ? ' is-negative' : ''}`}>{won(ledger?.profitTotal)}</strong>
          </div>
          <div className={`st-tile st-tile-unpaid${ledger && ledger.unpaidTotal > 0 ? ' is-warn' : ''}`}>
            <span className="st-tile-label">미지급</span>
            <strong className="st-tile-value">{won(ledger?.unpaidTotal)}</strong>
          </div>
        </>
      )}
    </div>
  );
}
