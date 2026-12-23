// 계량 화면을 열어 둔 동안 주문과 기록이 바뀌었을 때의 순수 규칙: 무엇이 바뀌었는지, 서버 기록과 화면 기록을 어떻게 합칠지.
// 화면·DB 없이 돌아가는 순수 함수만 둔다(테스트: src/lib/weighing-live.test.ts).
import type { WeighLine } from './lines';
import type { WeighRecord } from './session';

export interface LineChange {
  before: WeighLine;
  after: WeighLine;
}

export interface LineDiff {
  added: WeighLine[];
  removed: WeighLine[]; // 취소·전량 미출고·삭제, 또는 저울에 안 올리는 단위로 바뀐 줄
  changed: LineChange[]; // 수량이나 단위가 바뀐 줄
}

/** 앞서 보던 주문 줄과 새로 받은 줄을 견준다. */
export function diffLines(before: WeighLine[], after: WeighLine[]): LineDiff {
  const old = new Map(before.map((l) => [l.itemId, l]));
  const now = new Set(after.map((l) => l.itemId));
  return {
    added: after.filter((l) => !old.has(l.itemId)),
    removed: before.filter((l) => !now.has(l.itemId)),
    changed: after.flatMap((l) => {
      const was = old.get(l.itemId);
      return was && (was.quantity !== l.quantity || was.unit !== l.unit) ? [{ before: was, after: l }] : [];
    }),
  };
}

/** 주문이 취소되거나 지워져 갈 곳이 없어진 기록("남은 것"). */
export function leftoversOf(records: WeighRecord[], lines: WeighLine[]): WeighRecord[] {
  const known = new Set(lines.map((l) => l.itemId));
  return records.filter((r) => !known.has(r.itemId));
}

/**
 * 서버에서 새로 받은 기록을 화면 기록에 합친다. 다른 기기에서 담거나 고친 것도 따라온다.
 * keep: 아직 서버에 없거나(저장 중·실패·시험 무게) 방금 이 화면에서 손댄 기록. 서버 값이 그보다 옛것일 수 있어 화면 값을 지킨다.
 * dropped: 이 화면에서 지운 기록. 서버 값이 옛것이면 되살아날 수 있어 넣지 않는다.
 */
export function reconcileRecords(local: WeighRecord[], server: WeighRecord[], keep: ReadonlySet<string>, dropped: ReadonlySet<string>): WeighRecord[] {
  const byId = new Map(server.map((r) => [r.id, r]));
  const mine = new Set(local.map((r) => r.id));
  return [
    ...local.flatMap((r) => (keep.has(r.id) ? [r] : byId.has(r.id) ? [byId.get(r.id) as WeighRecord] : [])),
    ...server.filter((r) => !mine.has(r.id) && !dropped.has(r.id)),
  ];
}
