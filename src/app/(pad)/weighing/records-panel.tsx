'use client';

import { ArrowRight, Pencil, X } from 'lucide-react';
import type { ProductTile } from '@/lib/weighing/lines';
import { fitGroups, groupRecords, type RecordGroup, type WeighRecord } from '@/lib/weighing/session';
import { CustomerGrid, type CustomerItem } from './customer-grid';
import { fmt } from './pad-ui';

// 상품 안에서 보는 "담은 기록": 고객마다 카드 한 장, 무게 칸마다 맞교환(무게 누르기)·옮기기(→)·지우기(X). 옆 패널(저울 대기·끝난 화면)과 전체 보기 창이 같은 카드를 쓴다.

const PANEL_ROWS = 5; // 옆 패널에 보이는 무게 칸 수. 넘으면 "모두 보기"

const hhmm = (at: number): string => new Date(at).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false });
export const recordText = (r: WeighRecord): string => `${fmt(r.grams)}g${r.pieces === null ? '' : ` · ${fmt(r.pieces)}마리`}`;

function timesOf(records: WeighRecord[]): string {
  const first = hhmm(records[0].at);
  const last = hhmm(records[records.length - 1].at);
  return first === last ? first : `${first}~${last}`;
}

const countText = (groups: RecordGroup[]): string => `${groups.length}곳 · ${groups.reduce((n, g) => n + g.records.length, 0)}건`;

// 기록 하나에 할 수 있는 일. 무게를 누르면 맞교환 상대를 고르는 중이 되고(selectedId), 다른 고객의 무게를 누르면 서로 바뀐다.
export interface RecordActions {
  selectedId: string | null;
  onSelect: (id: string) => void;
  onMove: (id: string) => void;
  onDelete: (id: string) => void;
}

const ICON = 'flex h-[56px] w-[56px] flex-none items-center justify-center rounded-xl';

function RecordCard({ group, hidden = 0, wide, actions }: { group: RecordGroup; hidden?: number; wide: boolean; actions: RecordActions }) {
  const edited = group.records.some((r) => r.edited);
  const stacked = !wide && group.records.some((r) => r.pieces !== null); // 바구니째는 무게 칸이 길어서 이름 아래에 놓는다
  return (
    <div className={`flex gap-3 rounded-2xl border-2 py-2 pl-4 pr-2 ${group.leftover ? 'border-[#dc2626] bg-[#fef2f2]' : 'border-slate-200 bg-white'} ${stacked ? 'flex-col' : 'items-start'}`}>
      <div className={`min-w-0 pt-1 ${wide ? 'w-[260px] flex-none' : stacked ? '' : 'flex-1'}`}>
        <div className="break-keep text-[24px] font-bold leading-[1.25] text-[#1a1a2e]">{group.customer}</div>
        <div className="text-[18px] leading-[1.35] text-slate-500">
          {group.leftover ? <b className="text-[#b91c1c]">⚠ 남은 것 · 주문에서 빠짐</b> : timesOf(group.records)}
          {edited && <b className="text-[#92400e]"> · 수정됨</b>}
        </div>
        {hidden > 0 && <div className="text-[18px] font-bold leading-[1.35] text-[#92400e]">앞에 {hidden}건 더 있어요</div>}
      </div>
      <div className={wide ? 'flex min-w-0 flex-1 flex-wrap justify-end gap-2' : 'flex flex-none flex-col items-end gap-2'}>
        {group.records.map((r) => {
          const selected = actions.selectedId === r.id;
          const name = `${group.customer} ${recordText(r)}`;
          return (
            <div key={r.id} className="flex items-center gap-[6px]">
              <button
                type="button"
                onClick={() => actions.onSelect(r.id)}
                disabled={group.leftover} // 빠진 주문의 자리로 다른 생선을 보낼 수는 없다. 옮기기만 된다
                aria-pressed={selected}
                aria-label={`${name} 바꾸기`}
                className={`flex h-[56px] items-center gap-2 whitespace-nowrap rounded-xl border-[3px] px-3 pb-[.1em] text-[26px] font-black leading-none tabular-nums ${
                  selected ? 'border-[#1d4ed8] bg-[#1d4ed8] text-white' : r.edited ? 'border-[#f59e0b] bg-[#fef3c7] text-[#78350f]' : 'border-slate-300 bg-slate-50 text-[#003057]'
                }`}
              >
                {r.edited && <Pencil size={20} strokeWidth={2.6} aria-hidden="true" />}
                {recordText(r)}
              </button>
              <button type="button" onClick={() => actions.onMove(r.id)} aria-label={`${name} 옮기기`} title="다른 고객으로 옮기기" className={`${ICON} bg-[#dbeafe] text-[#1d4ed8]`}>
                <ArrowRight size={32} strokeWidth={3} />
              </button>
              <button type="button" onClick={() => actions.onDelete(r.id)} aria-label={`${name} 지우기`} title="지우기" className={`${ICON} bg-[#fee2e2] text-[#991b1b]`}>
                <X size={32} strokeWidth={3} />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// 카드 위 한 줄 안내: 평소에는 맞교환 방법, 하나를 고른 뒤에는 다음에 누를 것.
function SwapHint({ groups, actions }: { groups: RecordGroup[]; actions: RecordActions }) {
  const picked = groups.flatMap((g) => g.records.map((r) => ({ g, r }))).find(({ r }) => r.id === actions.selectedId);
  if (picked)
    return (
      <div className="flex-none rounded-xl bg-[#1d4ed8] px-4 py-2 text-[22px] font-bold leading-snug text-white">{recordText(picked.r)} 선택 · 바꿀 다른 고객의 무게를 누르세요</div>
    );
  if (groups.filter((g) => !g.leftover).length < 2) return null;
  return <div className="flex-none px-1 text-[20px] leading-snug text-slate-600">무게 두 개를 차례로 누르면 서로 바뀌어요</div>;
}

export function RecordsPanel({ tile, records, leftovers, actions, onAll }: { tile: ProductTile; records: WeighRecord[]; leftovers: WeighRecord[]; actions: RecordActions; onAll: () => void }) {
  const groups = groupRecords(tile, records, leftovers);
  const shown = fitGroups(groups, PANEL_ROWS);
  const more = shown.length < groups.length || shown.some((g) => g.hidden > 0);
  return (
    <div className="flex h-full w-[520px] flex-none flex-col gap-3 rounded-3xl bg-slate-200/70 p-4">
      <div className="flex flex-none items-baseline justify-between px-1">
        <span className="text-[28px] font-black text-[#003057]">담은 기록</span>
        <span className="text-[22px] font-bold text-slate-600">{groups.length > 0 ? countText(groups) : '0건'}</span>
      </div>
      <SwapHint groups={groups} actions={actions} />
      {groups.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center">
          <div className="text-[26px] font-bold text-slate-600">아직 담은 기록이 없어요</div>
          <div className="text-[22px] leading-snug text-slate-500">
            담으면 여기에 나타나요
            <br />
            잘못 담았으면 여기서 옮기거나 지워요
          </div>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">
          {shown.map((g) => (
            <RecordCard key={g.key} group={g} hidden={g.hidden} wide={false} actions={actions} />
          ))}
        </div>
      )}
      {more && (
        <button type="button" onClick={onAll} className="flex h-[64px] flex-none items-center justify-center rounded-2xl border-[3px] border-[#003057] bg-white pb-[.12em] text-[26px] font-bold leading-none text-[#003057]">
          모두 보기 · {countText(groups)}
        </button>
      )}
    </div>
  );
}

export function RecordsSheet({ tile, records, leftovers, actions, onClose }: { tile: ProductTile; records: WeighRecord[]; leftovers: WeighRecord[]; actions: RecordActions; onClose: () => void }) {
  const groups = groupRecords(tile, records, leftovers);
  return (
    <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/55">
      <div className="flex max-h-[740px] w-[1160px] flex-col gap-4 rounded-[28px] bg-white p-8">
        <div className="flex flex-none items-center justify-between gap-6">
          <div className="text-[38px] font-black leading-tight text-[#003057]">{tile.name} 담은 기록</div>
          <span className="flex-none text-[26px] font-bold text-slate-600">{groups.length > 0 ? countText(groups) : ''}</span>
        </div>
        <SwapHint groups={groups} actions={actions} />
        {groups.length === 0 ? (
          <div className="py-10 text-center text-[28px] text-slate-600">담은 기록이 없어요</div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto rounded-2xl bg-slate-200/70 p-3">
            {groups.map((g) => (
              <RecordCard key={g.key} group={g} wide actions={actions} />
            ))}
          </div>
        )}
        <button type="button" onClick={onClose} className="flex h-[80px] flex-none items-center justify-center rounded-3xl bg-[#003057] pb-[.12em] text-[34px] font-black leading-none text-white">
          닫기
        </button>
      </div>
    </div>
  );
}

// 기록을 옮길 고객 고르기: 아직 다 담지 않은 고객만 보인다. 누르면 바로 옮긴다.
export function MoveDialog({ customer, record, items, onPick, onClose }: { customer: string; record: WeighRecord; items: CustomerItem[]; onPick: (itemId: string) => void; onClose: () => void }) {
  return (
    <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/55">
      <div className="flex w-[1160px] flex-col gap-5 rounded-[28px] bg-white p-8">
        <div className="text-[38px] font-black leading-tight text-[#003057]">어느 고객으로 옮길까요?</div>
        <div className="break-keep rounded-2xl bg-slate-100 px-6 py-3 text-[26px] font-bold leading-snug text-[#1a1a2e]">
          {customer} · <span className="text-[#003057]">{recordText(record)}</span>
        </div>
        {items.length > 0 ? (
          <CustomerGrid items={items} width={1096} height={400} onPick={onPick} />
        ) : (
          <div className="py-8 text-center text-[28px] leading-snug text-slate-600">
            이 상품에 남은 고객이 없어요
          </div>
        )}
        <button type="button" onClick={onClose} className="flex h-[80px] items-center justify-center rounded-3xl border-[3px] border-slate-400 bg-white pb-[.12em] text-[32px] font-bold leading-none text-slate-700">
          옮기지 않을게요
        </button>
      </div>
    </div>
  );
}

export function DeleteDialog({ customer, leftover, record, onConfirm, onClose }: { customer: string; leftover: boolean; record: WeighRecord; onConfirm: () => void; onClose: () => void }) {
  return (
    <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/55">
      <div className="flex w-[860px] flex-col gap-6 rounded-[28px] bg-white p-8">
        <div className="text-[38px] font-black leading-tight text-[#003057]">이 기록을 지울까요?</div>
        <div className="flex flex-col gap-1 rounded-2xl bg-slate-100 px-6 py-4">
          <span className="break-keep text-[32px] font-bold leading-tight text-[#1a1a2e]">{customer}</span>
          <span className="text-[30px] font-black leading-tight text-[#003057]">
            {recordText(record)} <span className="text-[24px] font-medium text-slate-600">· {hhmm(record.at)}에 담음</span>
          </span>
        </div>
        <div className="text-[26px] leading-snug text-slate-700">{leftover ? '지우면 이 남은 것 기록이 없어져요.' : '지우면 이 고객은 다시 남은 고객이 돼요.'}</div>
        <div className="flex gap-4">
          <button type="button" onClick={onClose} className="flex h-[88px] flex-1 items-center justify-center rounded-3xl border-[3px] border-slate-400 bg-white pb-[.12em] text-[34px] font-bold leading-none text-slate-700">
            그대로 둘게요
          </button>
          <button type="button" onClick={onConfirm} className="flex h-[88px] flex-1 items-center justify-center rounded-3xl bg-[#b91c1c] pb-[.12em] text-[34px] font-black leading-none text-white">
            지울게요
          </button>
        </div>
      </div>
    </div>
  );
}
