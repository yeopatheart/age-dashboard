'use client';

import { useState } from 'react';
import type { WeighLine } from '@/lib/weighing/lines';
import type { WeighRecord } from '@/lib/weighing/session';
import { allocate, needMore, orderedOf, shortagesFrom, type CutLine, type Shortages } from '@/lib/weighing/shortage';
import { NumberPad } from './number-pad';
import { fmt } from './pad-ui';

// 물량이 모자랄 때: 남은 양을 적고, 먼저 받을 고객부터 누르면 그 순서대로 채운다. 물량이 다 나뉘면 나머지 고객은 "못 줌"이 된다.
// 이미 줄인 고객은 위에 모여 있고 하나씩 주문대로 되돌릴 수 있다. 실제 주문과 정산은 바뀌지 않는다.
export function ShortageSheet({ productName, unit, lines, records, cut, onSave, onRestore, onClose }: {
  productName: string;
  unit: WeighLine['unit'];
  lines: WeighLine[]; // 이 단위로 아직 덜 담은 고객
  records: WeighRecord[];
  cut: CutLine[]; // 이미 적게 주기로 한 고객
  onSave: (shortages: Shortages) => void;
  onRestore: (itemId: string) => void;
  onClose: () => void;
}) {
  const [stock, setStock] = useState<number | null>(null);
  const [padOpen, setPadOpen] = useState(false);
  const [order, setOrder] = useState<string[]>([]);
  const u = unit === 'kg' ? 'g' : '마리';
  const amount = (n: number) => `${fmt(n)}${u}`;
  const total = lines.reduce((sum, l) => sum + needMore(l, records), 0);
  const enough = stock !== null && stock >= total;
  const { given, rest } = allocate(lines, records, stock ?? 0, order);
  const ready = stock !== null && !enough && rest === 0 && (order.length > 0 || stock === 0);
  const toggle = (id: string) => setOrder((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));

  const box = 'flex flex-1 flex-col justify-center gap-1 rounded-2xl border-[3px] px-6';
  return (
    <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/55">
      <div className="flex h-[752px] w-[1240px] flex-col gap-4 rounded-[28px] bg-white p-7">
        <div className="flex flex-none items-center justify-between">
          <div className="text-[36px] font-black leading-tight text-[#003057]">{productName} · 물량이 모자라요</div>
          <button type="button" onClick={onClose} className="flex h-[60px] items-center rounded-2xl border-[3px] border-slate-400 bg-white px-8 pb-[.12em] text-[26px] font-bold leading-none text-slate-700">
            닫기
          </button>
        </div>

        {cut.length > 0 && (
          <div className="flex max-h-[150px] flex-none flex-wrap gap-2 overflow-y-auto rounded-2xl bg-[#fef2f2] p-3">
            {cut.map(({ line, allowed }) => (
              <div key={line.itemId} className="flex h-[56px] items-center gap-3 rounded-xl bg-white pl-4 text-[22px]">
                <b className="text-[#1a1a2e]">{line.customer}</b>
                <span className="font-bold text-[#b91c1c]">{allowed === 0 ? '못 줌' : `${fmt(orderedOf(line))} → ${fmt(allowed)}${line.unit === 'kg' ? 'g' : '마리'}`}</span>
                <button type="button" onClick={() => onRestore(line.itemId)} className="flex h-[56px] items-center rounded-xl bg-[#003057] px-4 pb-[.1em] text-[22px] font-bold leading-none text-white">
                  주문대로
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="flex h-[96px] flex-none gap-4">
          <div className={`${box} border-slate-200`}>
            <span className="text-[20px] leading-none text-slate-600">더 필요한 양</span>
            <span className="text-[34px] font-black leading-[1.15] tabular-nums">{amount(total)}</span>
          </div>
          <button type="button" onClick={() => setPadOpen(true)} className={`${box} items-start text-left ${stock === null ? 'border-[#f59e0b] bg-[#fef3c7]' : 'border-[#003057] bg-white'}`}>
            <span className="text-[20px] leading-none text-slate-600">남은 물량</span>
            <span className="text-[34px] font-black leading-[1.15] tabular-nums text-[#003057]">{stock === null ? '눌러서 적기' : amount(stock)}</span>
          </button>
          <div className={`${box} ${stock !== null && !enough ? 'border-[#f59e0b] bg-[#fffbeb]' : 'border-slate-200'}`}>
            <span className="text-[20px] leading-none text-slate-600">모자란 양</span>
            <span className="text-[34px] font-black leading-[1.15] tabular-nums">{stock === null ? '—' : enough ? '충분해요' : amount(total - stock)}</span>
          </div>
        </div>

        {stock === null || enough ? (
          <div className="flex flex-1 items-center justify-center text-center text-[32px] font-bold leading-snug text-slate-600">
            {lines.length === 0 ? '덜 담은 고객이 없어요' : enough ? '물량이 충분해서 나눌 필요가 없어요' : `지금 남아 있는 생선의 ${unit === 'kg' ? '무게(g)' : '마리 수'}를 먼저 적어 주세요`}
          </div>
        ) : (
          <>
            <div className="flex-none text-[24px] text-slate-700">먼저 받을 고객부터 차례로 눌러 주세요. 다시 누르면 빠져요.</div>
            <div className="grid min-h-0 flex-1 auto-rows-[68px] grid-cols-2 content-start gap-2 overflow-y-auto">
              {lines.map((l) => {
                const rank = order.indexOf(l.itemId);
                const more = needMore(l, records);
                const got = given.get(l.itemId) ?? 0;
                const full = rank >= 0 && got >= more;
                const none = got === 0 && (rank >= 0 || rest === 0);
                const text = full ? '전부' : got > 0 ? `${amount(got)}만` : none ? '못 줌' : '';
                return (
                  <button
                    key={l.itemId}
                    type="button"
                    aria-pressed={rank >= 0}
                    onClick={() => toggle(l.itemId)}
                    className={`flex min-w-0 items-center gap-3 rounded-2xl border-[3px] px-4 text-left ${rank >= 0 ? 'border-[#003057] bg-[#e8eef4]' : 'border-slate-300 bg-white'}`}
                  >
                    <span className={`flex h-[44px] w-[44px] flex-none items-center justify-center rounded-full pb-[.06em] text-[24px] font-black leading-none ${rank >= 0 ? 'bg-[#003057] text-white' : 'border-[3px] border-dashed border-slate-400'}`}>{rank >= 0 ? rank + 1 : ''}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block break-keep text-[22px] font-bold leading-[1.15] text-[#1a1a2e]">{l.customer}</span>
                      <span className="block text-[18px] leading-[1.25] text-slate-600">더 필요한 양 {amount(more)}</span>
                    </span>
                    {text && <span className={`flex-none text-[24px] font-black ${full ? 'text-[#15803d]' : got > 0 ? 'text-[#b45309]' : 'text-[#b91c1c]'}`}>{text}</span>}
                  </button>
                );
              })}
            </div>
            <div className="flex flex-none items-center gap-6">
              <div className="w-[440px] text-[26px] font-bold leading-snug">
                {rest === 0 ? <span className="text-[#15803d]">✓ 남은 물량을 모두 나눴어요</span> : <span className="text-[#b45309]">아직 {amount(rest)} 남았어요</span>}
              </div>
              <button
                type="button"
                disabled={!ready}
                onClick={() => onSave(shortagesFrom(lines, records, given))}
                className={`flex h-[84px] flex-1 items-center justify-center rounded-3xl pb-[.12em] text-[34px] font-black leading-none ${ready ? 'bg-[#16a34a] text-white' : 'bg-slate-300 text-slate-500'}`}
              >
                이대로 정할게요
              </button>
            </div>
          </>
        )}
      </div>
      {padOpen && (
        <NumberPad
          title="남은 물량을 적어 주세요"
          hint={`${productName} · 아직 담지 않고 남아 있는 ${unit === 'kg' ? '생선의 무게예요 (1kg = 1,000g)' : '마리 수예요'}. 하나도 없으면 0을 적어요.`}
          unit={u}
          initial={stock}
          maxDigits={unit === 'kg' ? 6 : 4}
          allowZero
          onConfirm={(n) => {
            setStock(n);
            setOrder([]);
            setPadOpen(false);
          }}
          onClose={() => setPadOpen(false)}
        />
      )}
    </div>
  );
}
