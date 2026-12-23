'use client';

import type { ReactNode } from 'react';
import { ArrowRight, X } from 'lucide-react';
import type { ProductTile, WeighDay } from '@/lib/weighing/lines';
import { isLineDone, isTileDone, kgText, openLines, type WeighRecord } from '@/lib/weighing/session';
import { needMore, orderedOf, type CutLine } from '@/lib/weighing/shortage';
import { fmt, PadBody, PadTop, productColor } from './pad-ui';
import { recordText } from './records-panel';

const amountOf = (unit: 'mi' | 'kg', n: number): string => `${fmt(n)}${unit === 'kg' ? 'g' : '미'}`;

function Section({ title, count, tone, children }: { title: string; count: number; tone: 'red' | 'amber' | 'blue'; children: ReactNode }) {
  if (count === 0) return null;
  const color = { red: 'border-[#dc2626] bg-[#fef2f2] text-[#991b1b]', amber: 'border-[#f59e0b] bg-[#fffbeb] text-[#92400e]', blue: 'border-[#93c5fd] bg-[#eff6ff] text-[#1e40af]' }[tone];
  return (
    <section className={`flex flex-none flex-col gap-2 rounded-2xl border-[3px] p-4 ${color}`}>
      <h2 className="text-[26px] font-black leading-tight">
        {title} · {count}건
      </h2>
      {children}
    </section>
  );
}

const ROW = 'flex min-h-[60px] items-center gap-3 rounded-xl bg-white py-2 pl-4 pr-2 text-[22px] leading-snug text-[#1a1a2e]';
const BTN = 'flex h-[56px] flex-none items-center justify-center whitespace-nowrap rounded-xl px-5 pb-[.1em] text-[22px] font-bold leading-none';

// 오늘 마감: 아직 확인할 것(남은 것·덜 담은 고객·못 준 고객·안 뽑힌 라벨)을 한 화면에 모은다. 보기만 하는 화면이라 눌러도 잠기지 않는다.
export function CloseScreen({ day, tiles, records, leftovers, cut, failedCount, unprintedCount, scaleConnected, onOpen, onMove, onDelete, onPrint, onRetry, onBack, onHelp }: {
  day: WeighDay;
  tiles: ProductTile[];
  records: WeighRecord[];
  leftovers: WeighRecord[];
  cut: CutLine[];
  failedCount: number;
  unprintedCount: number;
  scaleConnected: boolean;
  onOpen: (tile: ProductTile) => void;
  onMove: (record: WeighRecord) => void;
  onDelete: (id: string) => void;
  onPrint: () => void;
  onRetry: () => void;
  onBack: () => void;
  onHelp: () => void;
}) {
  const unfinished = tiles.flatMap((tile) => openLines(tile, records).map((line) => ({ tile, line })));
  const undecided = Object.entries(day.undecided);
  const clear = leftovers.length + unfinished.length + undecided.length + failedCount + unprintedCount + cut.length === 0;
  return (
    <>
      <PadTop title="오늘 마감" back={{ label: '상품 고르기', onClick: onBack }} scaleConnected={scaleConnected} onHelp={onHelp} />
      <PadBody className="flex items-stretch gap-6">
        <div className="flex min-w-0 flex-1 flex-col gap-3 overflow-y-auto">
          {clear && (
            <div className="flex flex-1 flex-col items-center justify-center gap-4 rounded-3xl bg-[#dcfce7] text-[#166534]">
              <div className="text-[90px] leading-none">✓</div>
              <div className="text-[44px] font-black leading-tight">모두 끝났어요</div>
            </div>
          )}
          <Section title="저장 안 된 기록" count={failedCount} tone="red">
            <button type="button" onClick={onRetry} className={`${BTN} bg-[#991b1b] text-white`}>
              다시 저장
            </button>
          </Section>
          <Section title="남은 것 · 주문에서 빠졌어요" count={leftovers.length} tone="red">
            {leftovers.map((r) => (
              <div key={r.id} className={ROW}>
                <span className="min-w-0 flex-1 break-keep">
                  <b>{r.product}</b> {recordText(r)} · {r.customer}
                </span>
                <button type="button" onClick={() => onMove(r)} aria-label={`${r.customer} ${r.product} 옮기기`} className={`${BTN} !w-[56px] !px-0 bg-[#dbeafe] text-[#1d4ed8]`}>
                  <ArrowRight size={32} strokeWidth={3} />
                </button>
                <button type="button" onClick={() => onDelete(r.id)} aria-label={`${r.customer} ${r.product} 지우기`} className={`${BTN} !w-[56px] !px-0 bg-[#fee2e2] text-[#991b1b]`}>
                  <X size={32} strokeWidth={3} />
                </button>
              </div>
            ))}
          </Section>
          <Section title="안 뽑힌 라벨" count={unprintedCount} tone="amber">
            <button type="button" onClick={onPrint} className={`${BTN} bg-[#92400e] text-white`}>
              라벨 뽑기
            </button>
          </Section>
          <Section title="덜 담은 고객" count={unfinished.length} tone="amber">
            {unfinished.map(({ tile, line }) => (
              <button key={line.itemId} type="button" onClick={() => onOpen(tile)} className={`${ROW} text-left`}>
                <span className="min-w-0 flex-1 break-keep">
                  <b>{line.product}</b> · {line.customer}
                </span>
                <b className="flex-none pr-2 text-[#92400e]">
                  {/* 무게 주문은 다 담았어도 "끝났어요"를 눌러야 끝난다 */}
                  {needMore(line, records) > 0 ? `${amountOf(line.unit, needMore(line, records))} 더` : '끝났어요 안 누름'} →
                </b>
              </button>
            ))}
          </Section>
          <Section title="못 준 고객 · 주문 목록에서 미출고로 적어 주세요" count={cut.length} tone="blue">
            {cut.map(({ line, allowed }) => (
              <div key={line.itemId} className={ROW}>
                <span className="min-w-0 flex-1 break-keep">
                  <b>{line.product}</b> · {line.customer}
                </span>
                <b className="flex-none pr-2 text-[#b91c1c]">
                  {allowed === 0 ? `${amountOf(line.unit, orderedOf(line))} 못 줌` : `${amountOf(line.unit, orderedOf(line))} 중 ${amountOf(line.unit, orderedOf(line) - allowed)} 못 줌`}
                </b>
              </div>
            ))}
          </Section>
          <Section title="수량 미정 상품" count={undecided.length} tone="amber">
            {undecided.map(([name, customers]) => (
              <div key={name} className={ROW}>
                <b>{name}</b> 고객 {customers}곳
              </div>
            ))}
          </Section>
          {day.others.length > 0 && (
            <div className="flex-none rounded-2xl bg-slate-200/70 px-4 py-3 text-[20px] leading-snug text-slate-700">
              저울에 올리지 않는 주문: {day.others.map((o) => `${o.product} ${fmt(o.quantity)}${o.unit}`).join(', ')}
            </div>
          )}
        </div>

        <div className="flex w-[520px] flex-none flex-col gap-2 rounded-3xl bg-slate-200/70 p-4">
          <div className="flex-none px-1 text-[28px] font-black text-[#003057]">상품별 오늘 기록</div>
          <div className="flex min-h-0 flex-1 flex-col gap-[6px] overflow-y-auto">
            {tiles.map((tile) => {
              const done = tile.lines.filter((l) => isLineDone(l, records)).length;
              const mine = records.filter((r) => tile.lines.some((l) => l.itemId === r.itemId));
              const finished = isTileDone(tile, records);
              return (
                <button key={tile.key} type="button" onClick={() => onOpen(tile)} className="flex min-h-[60px] flex-none items-center gap-3 rounded-xl bg-white px-3 py-1 text-left">
                  <i className="h-[36px] w-[10px] flex-none rounded-md" style={{ background: productColor(tile.name) }} />
                  <span className="min-w-0 flex-1">
                    <span className="block break-keep text-[22px] font-bold leading-[1.2] text-[#1a1a2e]">{tile.name}</span>
                    <span className="block text-[18px] leading-[1.25] text-slate-600">{mine.length > 0 ? `${mine.length}건 · ${kgText(mine.reduce((sum, r) => sum + r.grams, 0))}` : '기록 없음'}</span>
                  </span>
                  <span className={`flex-none text-[22px] font-bold ${finished ? 'text-[#15803d]' : 'text-[#b45309]'}`}>{finished ? '✓ 끝' : `${done}/${tile.lines.length}곳`}</span>
                </button>
              );
            })}
          </div>
        </div>
      </PadBody>
    </>
  );
}
