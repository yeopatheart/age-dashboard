// 박스 할당 이력(0080): 제출·삭제 때 저장하는 구성 한 장(snapshot)을 만들고, 읽을 때 검증하고, 한 줄 요약을 만든다. 순수 함수라 서버·화면이 같이 쓴다.
// snapshot은 jsonb라 DB가 모양을 보장하지 않는다. 읽을 때 parseSnapshot으로 하나씩 검증한다(any를 쓰지 않는다).
import { normalizeMergeGroups, type MergeGroups } from '../box-merge.ts'; // 상대 경로+.ts: 단위 테스트(node --test)가 @ 별칭을 못 푼다

export const HISTORY_KEEP_DAYS = 3; // 달력 기준. 0080의 purge_packing_assign_history()와 같은 값

export type HistoryEventKind = 'submit' | 'delete';

export interface HistoryItem {
  productName: string;
  unit: string;
  quantity: number;
}

export interface HistoryBox {
  name: string;
  dims: string | null; // "40×30×20"(cm), 모르면 null
  isMulbong: boolean;
  items: HistoryItem[];
}

export interface HistorySnapshot {
  boxes: HistoryBox[];
  mergeGroups: MergeGroups; // 박스 순번(1부터) 묶음
  itemsVerified: boolean | null; // 삭제 기록에서는 지운 기록의 값
}

export const dimsText = (w: number | null, d: number | null, h: number | null): string | null =>
  w == null && d == null && h == null ? null : `${w ?? '?'}×${d ?? '?'}×${h ?? '?'}`;

// 제출 직후의 구성. mergeGroups는 박스 수를 넘는 번호를 뺀다(저장된 묶음과 같은 규칙).
export function snapshotOfSubmission(input: { boxes: HistoryBox[]; mergeGroups: unknown; itemsVerified: boolean }): HistorySnapshot {
  return { boxes: input.boxes, mergeGroups: normalizeMergeGroups(input.mergeGroups, input.boxes.length), itemsVerified: input.itemsVerified };
}

interface RecordBoxRow {
  id: string;
  position: number;
  box_name: string;
  inner_width_cm: number | null;
  inner_depth_cm: number | null;
  inner_height_cm: number | null;
  is_mulbong_box: boolean;
}
interface RecordItemRow {
  packing_box_id: string;
  product_name: string;
  unit: string;
  quantity: number;
}

// 지우기 직전의 저장된 박스 기록(packing_boxes·packing_box_items 행)에서 만든 구성.
export function snapshotOfRecord(boxes: RecordBoxRow[], items: RecordItemRow[], mergeGroups: unknown, itemsVerified: boolean | null): HistorySnapshot {
  const ordered = [...boxes].sort((a, b) => a.position - b.position);
  return {
    boxes: ordered.map((b) => ({
      name: b.box_name,
      dims: dimsText(b.inner_width_cm, b.inner_depth_cm, b.inner_height_cm),
      isMulbong: b.is_mulbong_box,
      items: items.filter((it) => it.packing_box_id === b.id).map((it) => ({ productName: it.product_name, unit: it.unit, quantity: it.quantity })),
    })),
    mergeGroups: normalizeMergeGroups(mergeGroups, ordered.length),
    itemsVerified,
  };
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

// DB에서 읽은 jsonb를 검증한다. 모양이 틀리면 null(그 줄은 화면에서 뺀다).
export function parseSnapshot(raw: unknown): HistorySnapshot | null {
  if (!isRecord(raw) || !Array.isArray(raw.boxes)) return null;
  const boxes: HistoryBox[] = [];
  for (const b of raw.boxes) {
    if (!isRecord(b) || typeof b.name !== 'string' || !Array.isArray(b.items)) return null;
    const items: HistoryItem[] = [];
    for (const it of b.items) {
      if (!isRecord(it) || typeof it.productName !== 'string' || typeof it.unit !== 'string' || typeof it.quantity !== 'number' || !Number.isFinite(it.quantity)) return null;
      items.push({ productName: it.productName, unit: it.unit, quantity: it.quantity });
    }
    boxes.push({ name: b.name, dims: typeof b.dims === 'string' ? b.dims : null, isMulbong: b.isMulbong === true, items });
  }
  return { boxes, mergeGroups: normalizeMergeGroups(raw.mergeGroups, boxes.length), itemsVerified: typeof raw.itemsVerified === 'boolean' ? raw.itemsVerified : null };
}

export const mergeGroupsText = (groups: MergeGroups): string => groups.map((g) => `${g.join('·')}번`).join(', ');

// 목록 한 줄 요약: "박스 3개 · 합포장 1·2번", 삭제는 "박스 기록 삭제 (박스 3개였음)".
export function summaryText(event: HistoryEventKind, snapshot: HistorySnapshot): string {
  const count = snapshot.boxes.length;
  if (event === 'delete') return `박스 기록 삭제 (박스 ${count}개였음)`;
  return snapshot.mergeGroups.length > 0 ? `박스 ${count}개 · 합포장 ${mergeGroupsText(snapshot.mergeGroups)}` : `박스 ${count}개`;
}

const fmtQty = (n: number): string => String(Math.round(n * 100) / 100);
export const itemText = (it: HistoryItem): string => `${it.productName} ${fmtQty(it.quantity)}${it.unit}`;

// "12/05 10:32"(한국 시간)
export function historyTimeText(iso: string): string {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Seoul', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(iso));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('month')}/${get('day')} ${get('hour')}:${get('minute')}`;
}
