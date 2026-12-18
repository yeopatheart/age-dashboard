'use client';

import { estimateEm, fitFontPx, gridLayout } from '@/lib/weighing/fit-text';
import { paginate, TILES_PER_PAGE, type ProductTile } from '@/lib/weighing/lines';
import { customersLeft, isTileDone, leftOf, progressPct, type WeighRecord } from '@/lib/weighing/session';
import { fmt, PadBody, productColor } from './pad-ui';

const AREA_W = 1284; // 1340 - 좌우 여백 28×2
const GAP = 12;

interface Props {
  ordered: ProductTile[]; // 보여 줄 순서대로 정렬된 전체 상품 칸
  records: WeighRecord[];
  page: number;
  onPage: (page: number) => void;
  onOpen: (tile: ProductTile) => void;
}

// 상품 고르기: 한 화면에 TILES_PER_PAGE개, 넘으면 쪽으로 나눈다. 안 끝난 상품이 앞이라 1쪽에 할 일이 모인다.
export function ProductPick({ ordered, records, page, onPage, onOpen }: Props) {
  const pages = paginate(ordered, TILES_PER_PAGE);
  const current = Math.min(page, Math.max(0, pages.length - 1));
  const tiles = pages[current] ?? [];
  const hasPager = pages.length > 1;
  const gridH = 672 - (hasPager ? 88 : 0);
  // 칸이 적어도 너무 커지지 않게 최소 12칸 기준으로 배치한다.
  const g = gridLayout(Math.max(tiles.length, 12), AREA_W, gridH, GAP, 1.5);
  const nameMax = Math.min(46, Math.floor((g.cellH - 6 - 24 - 10 - 12) / 2.465));
  const qtyMax = Math.min(28, Math.round(nameMax * 0.66));
  const innerW = g.cellW - 6 - 12 - 12 - 12; // 테두리·띠·안쪽 여백

  return (
    <PadBody className="flex flex-col gap-[14px] !p-6">
      <div
        className="grid min-h-0 flex-1"
        style={{ gap: GAP, gridTemplateColumns: `repeat(${g.cols}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${g.rows}, minmax(0, 1fr))` }}
      >
        {tiles.map((tile) => {
          const done = isTileDone(tile, records);
          const left = leftOf(tile, records);
          const unitText = tile.unit === 'kg' ? 'g' : '미';
          const nameText = done ? `${tile.name} ✓` : tile.name;
          const nameFont = fitFontPx(nameText, innerW, nameMax, 18);
          const leftText = `${fmt(left)}${unitText}`;
          const withCustomers = `남음 ${leftText} · 고객 ${customersLeft(tile, records)}곳`;
          const qtyText = done ? '다 끝났어요' : estimateEm(withCustomers) * qtyMax <= innerW ? withCustomers : `남음 ${leftText}`;
          const qtyFont = fitFontPx(qtyText, innerW, qtyMax, 16);
          return (
            <button
              key={tile.key}
              type="button"
              onClick={() => onOpen(tile)}
              className={`relative flex min-h-0 min-w-0 flex-col justify-between overflow-hidden rounded-[18px] border-[3px] border-slate-200 py-3 pl-6 pr-3 text-left ${done ? 'bg-slate-100 opacity-60' : 'bg-white'}`}
            >
              <span className="absolute inset-y-0 left-0 w-3" style={{ background: productColor(tile.name) }} />
              <div className="font-black leading-[1.35] text-[#1a1a2e]" style={{ fontSize: nameFont }}>
                {nameText}
              </div>
              <div className="leading-[1.35] text-slate-700" style={{ fontSize: qtyFont }}>
                {qtyText}
              </div>
              <div className="h-[10px] overflow-hidden rounded-lg bg-slate-200">
                <i className={`block h-full ${done ? 'bg-green-500' : 'bg-[#003057]'}`} style={{ width: `${progressPct(tile, records)}%` }} />
              </div>
            </button>
          );
        })}
      </div>
      {hasPager && (
        <div className="flex h-[74px] flex-none items-center gap-3">
          <span className="mr-3 text-[22px] text-slate-500">전체 {ordered.length}개</span>
          {pages.map((list, index) => {
            const remain = list.filter((t) => !isTileDone(t, records)).length;
            const on = index === current;
            return (
              <button
                key={index}
                type="button"
                onClick={() => onPage(index)}
                className={`flex h-[74px] min-w-[190px] items-center justify-center gap-3 rounded-2xl border-[3px] border-[#003057] px-6 text-[28px] font-black leading-none ${on ? 'bg-[#003057] text-white' : 'bg-white text-[#003057]'}`}
              >
                {index + 1}쪽
                <span className={`rounded-full px-3 py-1 text-[20px] font-bold ${remain === 0 ? 'bg-slate-200 text-slate-600' : on ? 'bg-white text-[#003057]' : 'bg-[#fef3c7] text-[#92400e]'}`}>
                  {remain === 0 ? '다 끝남' : `남은 ${remain}개`}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </PadBody>
  );
}
