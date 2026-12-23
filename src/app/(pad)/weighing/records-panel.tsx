'use client';

import { X } from 'lucide-react';
import type { ProductTile } from '@/lib/weighing/lines';
import { fitGroups, groupRecords, type RecordGroup, type WeighRecord } from '@/lib/weighing/session';
import { fmt } from './pad-ui';

// 상품 안에서 보는 "담은 기록": 고객마다 카드 한 장, 무게 칸마다 지우기(X). 옆 패널(저울 대기·끝난 화면)과 전체 보기 창이 같은 카드를 쓴다.

const PANEL_ROWS = 5; // 옆 패널에 보이는 무게 칸 수. 넘으면 "모두 보기"

const hhmm = (at: number): string => new Date(at).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false });
export const recordText = (r: WeighRecord): string => `${fmt(r.grams)}g${r.pieces === null ? '' : ` · ${fmt(r.pieces)}마리`}`;

function timesOf(records: WeighRecord[]): string {
  const first = hhmm(records[0].at);
  const last = hhmm(records[records.length - 1].at);
  return first === last ? first : `${first}~${last}`;
}

const countText = (groups: RecordGroup[]): string => `${groups.length}곳 · ${groups.reduce((n, g) => n + g.records.length, 0)}건`;

function RecordCard({ group, hidden = 0, wide, onDelete }: { group: RecordGroup; hidden?: number; wide: boolean; onDelete: (id: string) => void }) {
  return (
    <div className="flex items-start gap-3 rounded-2xl border-2 border-slate-200 bg-white py-2 pl-4 pr-2">
      <div className={`min-w-0 pt-1 ${wide ? 'w-[300px] flex-none' : 'flex-1'}`}>
        <div className="break-keep text-[24px] font-bold leading-[1.25] text-[#1a1a2e]">{group.line.customer}</div>
        <div className="text-[18px] leading-[1.35] text-slate-500">{timesOf(group.records)}</div>
        {hidden > 0 && <div className="text-[18px] font-bold leading-[1.35] text-[#92400e]">앞에 {hidden}건 더 있어요</div>}
      </div>
      <div className={wide ? 'flex min-w-0 flex-1 flex-wrap justify-end gap-2' : 'flex flex-none flex-col items-end gap-2'}>
        {group.records.map((r) => (
          <div key={r.id} className="flex h-[56px] items-center gap-2 rounded-xl bg-slate-100 pl-4">
            <span className="whitespace-nowrap pb-[.1em] text-[26px] font-black leading-none tabular-nums text-[#003057]">{recordText(r)}</span>
            <button
              type="button"
              onClick={() => onDelete(r.id)}
              aria-label={`${group.line.customer} ${recordText(r)} 지우기`}
              className="flex h-[56px] w-[56px] flex-none items-center justify-center rounded-xl bg-[#fee2e2] text-[#991b1b]"
            >
              <X size={32} strokeWidth={3} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

export function RecordsPanel({ tile, records, onDelete, onAll }: { tile: ProductTile; records: WeighRecord[]; onDelete: (id: string) => void; onAll: () => void }) {
  const groups = groupRecords(tile, records);
  const shown = fitGroups(groups, PANEL_ROWS);
  const more = shown.length < groups.length || shown.some((g) => g.hidden > 0);
  return (
    <div className="flex h-full w-[480px] flex-none flex-col gap-3 rounded-3xl bg-slate-200/70 p-4">
      <div className="flex flex-none items-baseline justify-between px-1">
        <span className="text-[28px] font-black text-[#003057]">담은 기록</span>
        <span className="text-[22px] font-bold text-slate-600">{groups.length > 0 ? countText(groups) : '0건'}</span>
      </div>
      {groups.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center">
          <div className="text-[26px] font-bold text-slate-600">아직 담은 기록이 없어요</div>
          <div className="text-[22px] leading-snug text-slate-500">
            담으면 여기에 나타나요
            <br />
            잘못 담았으면 X를 눌러 지워요
          </div>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">
          {shown.map((g) => (
            <RecordCard key={g.line.itemId} group={g} hidden={g.hidden} wide={false} onDelete={onDelete} />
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

export function RecordsSheet({ tile, records, onDelete, onClose }: { tile: ProductTile; records: WeighRecord[]; onDelete: (id: string) => void; onClose: () => void }) {
  const groups = groupRecords(tile, records);
  return (
    <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/55">
      <div className="flex max-h-[740px] w-[1160px] flex-col gap-4 rounded-[28px] bg-white p-8">
        <div className="flex flex-none items-center justify-between gap-6">
          <div className="text-[38px] font-black leading-tight text-[#003057]">{tile.name} 담은 기록</div>
          <span className="flex-none text-[26px] font-bold text-slate-600">{groups.length > 0 ? countText(groups) : ''}</span>
        </div>
        {groups.length === 0 ? (
          <div className="py-10 text-center text-[28px] text-slate-600">담은 기록이 없어요</div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto rounded-2xl bg-slate-200/70 p-3">
            {groups.map((g) => (
              <RecordCard key={g.line.itemId} group={g} wide onDelete={onDelete} />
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

export function DeleteDialog({ customer, record, onConfirm, onClose }: { customer: string; record: WeighRecord; onConfirm: () => void; onClose: () => void }) {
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
        <div className="text-[26px] leading-snug text-slate-700">지우면 이 고객은 다시 남은 고객이 돼요.</div>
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
