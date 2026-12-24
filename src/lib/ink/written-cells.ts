// 손글씨가 있는 상품 칸 찾기(순수 함수). 그 칸에는 저울에서 온 숫자를 숨겨 두 숫자가 겹치지 않게 한다.
// 결정은 docs/decisions/2026-12-24-board-weights.md.
import { bounds, pathLength } from './gesture.ts'; // 상대 경로+.ts: 단위 테스트(node --test)가 @ 별칭을 못 푼다
import type { Pt } from './canvas.ts';
import type { Box } from './store.ts';

export interface WeightCell {
  id: string;
  chip: Box; // 상품 칸
  label: Box; // 그 칸에 얹은 숫자
}

// 줄을 그어 지운 선인지: 옆으로 길고 거의 곧다. 포장 완료 표시라 글씨로 보지 않는다(펜이 직선으로 알아보지 못해 줄에 붙은 것도 있다).
function isStrike(points: readonly Pt[]): boolean {
  const b = bounds([...points]);
  const width = b.right - b.left;
  if (width < 2 * (b.bottom - b.top)) return false;
  const first = points[0];
  const last = points[points.length - 1];
  return Math.hypot(last.x - first.x, last.y - first.y) > 0.9 * pathLength([...points]);
}

const MIN_HEIGHT = 0.35; // 칸 높이의 이만큼도 안 되는 획은 점·얼룩으로 본다
const LEFT_EDGE = 0.25; // 옆 칸에서 넘어온 글씨는 칸 왼쪽 끝에 걸친다. 가운데가 이보다 오른쪽이어야 이 칸의 글씨로 본다

export function writtenCells(strokes: readonly (readonly Pt[])[], cells: readonly WeightCell[]): Set<string> {
  const out = new Set<string>();
  for (const points of strokes) {
    if (points.length < 2 || isStrike(points)) continue;
    const b = bounds([...points]);
    const x = (b.left + b.right) / 2;
    const y = (b.top + b.bottom) / 2;
    for (const { id, chip, label } of cells) {
      if (out.has(id) || b.bottom - b.top < MIN_HEIGHT * chip.height) continue;
      const inside = y >= chip.top && y < chip.top + chip.height && x >= chip.left + LEFT_EDGE * chip.width && x < chip.left + chip.width;
      const covers = b.left < label.left + label.width && b.right > label.left && y >= label.top && y < label.top + label.height;
      if (inside || covers) out.add(id);
    }
  }
  return out;
}
