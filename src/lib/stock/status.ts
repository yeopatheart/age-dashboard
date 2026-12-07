// 박스 재고 화면의 상태 판정·정렬(결정: docs/decisions/2026-12-05-box-stock-mobile.md). 순수 함수라 화면과 단위 테스트가 같이 쓴다.
import { leadDelayDays } from './alert.ts'; // 상대 경로+.ts: 단위 테스트(node --test)가 @ 별칭을 못 푼다
import type { StockRow } from './overview.ts';

// recount: 계산한 재고가 0보다 적다(입고 누락 등) / order: 발주 필요 / soon: 내일이면 발주 필요 / ok: 충분 / unknown: 사용 기록이 없어 일수를 모른다 / uncounted: 아직 센 적 없다
export type StockLevel = 'recount' | 'order' | 'soon' | 'ok' | 'unknown' | 'uncounted';

export interface RowStatus {
  level: StockLevel;
  label: string;
  fill: number; // 막대 길이 0~1: 재고 일수 ÷ 확보 일수(채우려는 목표)
}

const LABEL: Record<StockLevel, string> = { recount: '다시 세기 필요', order: '발주 필요', soon: '곧 부족', ok: '충분', unknown: '일수 계산 불가', uncounted: '센 적 없음' };
const RANK: Record<StockLevel, number> = { recount: 0, order: 1, soon: 2, ok: 3, unknown: 4, uncounted: 5 };

// 발주 필요 = 재고 일수가 알림 기준(박스 할당 화면 알림과 같은 값, 토요일은 +1일) 이하. 곧 부족 = 그보다 1일 이내로 위(하루 지나면 기준 아래로 내려갈 수 있다).
export function stockStatus(row: StockRow, alertDays: number, targetDays: number, today: string): RowStatus {
  if (!row.estimate) return { level: 'uncounted', label: LABEL.uncounted, fill: 0 };
  if (row.estimate.negative) return { level: 'recount', label: LABEL.recount, fill: 0 };
  if (row.days === null) return { level: 'unknown', label: LABEL.unknown, fill: 0 };
  const threshold = alertDays + leadDelayDays(today);
  const level: StockLevel = row.days <= threshold ? 'order' : row.days <= threshold + 1 ? 'soon' : 'ok';
  return { level, label: LABEL[level], fill: targetDays > 0 ? Math.min(1, row.days / targetDays) : 0 };
}

export interface StatusRow {
  row: StockRow;
  status: RowStatus;
}

// 급한 순서: 다시 세기 → 발주 필요 → 곧 부족 → 충분 → 일수 불명, 같은 단계 안에서는 재고 일수가 적은 순. 센 적 없는 박스는 따로 뺀다.
// 아직 어느 박스도 센 적 없으면(첫 사용) hidden이 비고 shown도 비어서 화면이 첫 전수조사 안내를 보여 준다.
export function arrangeRows(rows: StockRow[], alertDays: number, targetDays: number, today: string): { shown: StatusRow[]; uncounted: StatusRow[]; firstTime: boolean } {
  const all = rows.map((row) => ({ row, status: stockStatus(row, alertDays, targetDays, today) }));
  const counted = all.filter((r) => r.status.level !== 'uncounted');
  const uncounted = all.filter((r) => r.status.level === 'uncounted');
  const shown = [...counted].sort((a, b) => RANK[a.status.level] - RANK[b.status.level] || (a.row.days ?? Infinity) - (b.row.days ?? Infinity) || a.row.box.name.localeCompare(b.row.box.name, 'ko'));
  return { shown, uncounted, firstTime: all.length > 0 && counted.length === 0 };
}

export interface StockSummary {
  recount: StatusRow[];
  order: StatusRow[];
  soon: StatusRow[];
}

export function summarize(rows: StatusRow[]): StockSummary {
  return { recount: rows.filter((r) => r.status.level === 'recount'), order: rows.filter((r) => r.status.level === 'order'), soon: rows.filter((r) => r.status.level === 'soon') };
}

// 다시 세기 화면의 "아침/저녁" 기본값: 한국 시간 14시 전이면 아침(오늘 박스가 아직 안 빠진 숫자), 이후면 저녁(이미 빠진 숫자). 사람이 바꿀 수 있다.
export const EVENING_START_HOUR_KST = 14;
export function defaultTodayDeducted(now: Date): boolean {
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Seoul', hour: '2-digit', hour12: false }).format(now));
  return hour >= EVENING_START_HOUR_KST;
}
