'use client';

import { useContext } from 'react';
import { estimateEm, fitFontPx, gridLayout } from '@/lib/weighing/fit-text';
import { paginate, TILES_PER_PAGE, type ProductTile } from '@/lib/weighing/lines';
import { customersLeft, isTileDone, kgText, leftOf, progressPct, type WeighRecord } from '@/lib/weighing/session';
import { fmt, PadBody, PadModeContext, productColor } from './pad-ui';

const AREA_W = 1284; // 1340 - 좌우 여백 28×2
const GAP = 12;

interface PagerProps {
  ordered: ProductTile[]; // 보여 줄 순서대로 정렬된 전체 상품 칸
  records: WeighRecord[];
  page: number;
  onPage: (page: number) => void;
}

// 쪽 버튼: 머리줄 제목 옆에 놓는다. 쪽마다 "미완료 N"(안 끝난 상품 수)을 같이 보여 줘서 다른 쪽의 할 일이 숨지 않는다. 쪽이 하나면 아무것도 그리지 않는다.
export function PagerButtons({ ordered, records, page, onPage }: PagerProps) {
  const modeLabel = useContext(PadModeContext);
  const pages = paginate(ordered, TILES_PER_PAGE);
  if (pages.length < 2) return null;
  const current = Math.min(page, pages.length - 1);
  const compact = pages.length > 2 || modeLabel !== null; // 자리가 모자라면 "미완료" 글자를 빼고 숫자만 보여 머리줄에 맞춘다
  return (
    <>
      {pages.map((list, index) => {
        const remain = list.filter((t) => !isTileDone(t, records)).length;
        const on = index === current;
        return (
          <button
            key={index}
            type="button"
            onClick={() => onPage(index)}
            className={`flex h-[52px] flex-none items-center gap-2 whitespace-nowrap rounded-xl border-2 px-3 pb-[.12em] text-[24px] font-black leading-none ${on ? 'border-white bg-white text-[#003057]' : 'border-white/55 text-white'}`}
          >
            {index + 1}쪽
            <span className={`flex h-[34px] items-center rounded-full px-3 pb-[.1em] text-[18px] font-bold ${remain === 0 ? 'bg-white/25 text-white' : 'bg-[#fef3c7] text-[#92400e]'}`}>
              {remain === 0 ? '완료' : compact ? remain : `미완료 ${remain}`}
            </span>
          </button>
        );
      })}
    </>
  );
}

interface Props {
  ordered: ProductTile[];
  records: WeighRecord[];
  page: number;
  undecided: Record<string, number>; // 수량 미정인 상품 → 고객 수
  onOpen: (tile: ProductTile) => void;
}

// 상품 고르기: 한 화면에 TILES_PER_PAGE개, 넘으면 쪽으로 나눈다. 안 끝난 상품이 앞이라 1쪽에 할 일이 모인다.
export function ProductPick({ ordered, records, page, undecided, onOpen }: Props) {
  const pages = paginate(ordered, TILES_PER_PAGE);
  const current = Math.min(page, Math.max(0, pages.length - 1));
  const tiles = pages[current] ?? [];
  const gridH = 680; // 머리줄(72) 아래 전부. 쪽 버튼은 머리줄에 있어서 카드가 이 높이를 다 쓴다.
  // 쪽이 여럿이면 마지막 쪽도 같은 칸 크기·자리로 보이게 한 쪽 분량(TILES_PER_PAGE)으로 배치하고, 한 쪽뿐이면 칸이 너무 커지지 않게 최소 12칸 기준으로 배치한다.
  const g = gridLayout(pages.length > 1 ? TILES_PER_PAGE : Math.max(tiles.length, 12), AREA_W, gridH, GAP, 1.5);
  const nameMax = Math.min(46, Math.floor((g.cellH - 6 - 24 - 10 - 12) / 2.465));
  const qtyMax = Math.min(28, Math.round(nameMax * 0.66));
  const innerW = g.cellW - 6 - 12 - 12 - 12; // 테두리·띠·안쪽 여백

  return (
    <PadBody className="!p-6">
      <div
        className="grid h-full"
        style={{ gap: GAP, gridTemplateColumns: `repeat(${g.cols}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${g.rows}, minmax(0, 1fr))` }}
      >
        {tiles.map((tile) => {
          const waiting = undecided[tile.name] ?? 0;
          if (tile.lines.length === 0) return <UndecidedCard key={tile.key} name={tile.name} count={waiting} nameFont={fitFontPx(tile.name, innerW, nameMax, 18)} qtyFont={qtyMax} />;
          const done = isTileDone(tile, records);
          const left = leftOf(tile, records);
          const nameText = done ? `${tile.name} ✓` : tile.name;
          const nameFont = fitFontPx(nameText, innerW, nameMax, 18);
          const leftText = [left.mi > 0 ? `${fmt(left.mi)}미` : '', left.g > 0 ? kgText(left.g) : ''].filter(Boolean).join(' + ') || '0'; // 상품 고르기에서만 무게를 kg으로 보인다(재는 화면은 g)
          const withCustomers = `잔량 ${leftText} · 고객 ${customersLeft(tile, records)}곳`;
          const qtyText = waiting > 0 ? `${done ? '완료' : `잔량 ${leftText}`} · 미정 ${waiting}곳` : done ? '완료' : estimateEm(withCustomers) * qtyMax <= innerW ? withCustomers : `잔량 ${leftText}`;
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
    </PadBody>
  );
}

// 주문은 들어왔는데 수량이 모두 미정인 상품. 수량이 정해지면 저절로 누를 수 있는 칸으로 바뀐다.
function UndecidedCard({ name, count, nameFont, qtyFont }: { name: string; count: number; nameFont: number; qtyFont: number }) {
  return (
    <div className="flex min-h-0 min-w-0 flex-col justify-center gap-2 rounded-[18px] border-[3px] border-dashed border-[#f59e0b] bg-[#fffbeb] py-3 pl-6 pr-3">
      <div className="font-black leading-[1.35] text-[#1a1a2e]" style={{ fontSize: nameFont }}>
        {name}
      </div>
      <div className="font-bold leading-[1.35] text-[#92400e]" style={{ fontSize: qtyFont }}>
        수량 미정 · 고객 {count}곳
      </div>
    </div>
  );
}
