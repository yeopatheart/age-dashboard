'use client';
import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type { OrderItem } from '@/lib/orders';
import { subscribeDayTable } from '@/lib/ink/board-ink-client';
import { createClient } from '@/lib/supabase/client';
import { boardWeightOf } from '@/lib/weighing/board';
import { countBoardWeighings, fetchBoardWeighings, type BoardWeighings } from '@/lib/weighing/board-client';

// 계량대에서 잰 무게를 주문 목록의 상품 칸 위에 얹는다(결정: docs/decisions/2026-12-24-board-weights.md).
// 주문 데이터와 따로 읽는다: 무게를 담을 때마다 주문 목록 전체를 다시 받지 않고, 무게를 못 읽어도 주문 목록은 그대로 돌아간다.

const NONE: BoardWeighings = { records: new Map(), shortages: {}, count: 0 };
const Ctx = createContext<BoardWeighings>(NONE);

const GATHER_MS = 800; // 잇달아 온 신호는 한 번에 읽는다
const FULL_EVERY = 20; // 안전 주기(15초) 이만큼마다 한 번은 건수가 같아도 다시 읽는다(신호를 놓친 맞교환·옮기기)

export function BoardWeightsProvider({ orderDate, children }: { orderDate: string; children: React.ReactNode }) {
  const [loaded, setLoaded] = useState<{ date: string; data: BoardWeighings } | null>(null);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let polls = 0;
    let count: number | null = null;
    let latest = 0;
    const supabase = createClient();
    const load = async () => {
      const turn = ++latest;
      try {
        const data = await fetchBoardWeighings(supabase, orderDate);
        if (cancelled || turn !== latest) return; // 늦게 온 옛 응답이 새 값을 덮지 않게 한다
        count = data.count;
        setLoaded({ date: orderDate, data });
      } catch (e) {
        // 보조 표시라 화면의 숫자를 그대로 두고 다음 신호·주기에 다시 읽는다.
        console.error(e instanceof Error ? e.message : e);
      }
    };
    void load();
    const stop = subscribeDayTable(supabase, 'weighings', orderDate, (reason) => {
      if (reason === 'poll' && ++polls % FULL_EVERY !== 0) {
        void countBoardWeighings(supabase, orderDate).then((now) => {
          if (!cancelled && now !== null && now !== count) void load();
        });
        return;
      }
      clearTimeout(timer);
      timer = setTimeout(() => void load(), GATHER_MS);
    });
    return () => {
      cancelled = true;
      clearTimeout(timer);
      stop();
    };
  }, [orderDate]);

  // 날짜를 옮긴 직후에는 앞 날짜의 무게를 쓰지 않는다.
  return <Ctx.Provider value={loaded?.date === orderDate ? loaded.data : NONE}>{children}</Ctx.Provider>;
}

// 무게가 얹힌 칸이 바뀌면 달라지는 값. 필기 층이 이 값이 바뀔 때 손글씨가 있는 칸을 다시 찾는다.
export function useWeighedKey(): string {
  const { records } = useContext(Ctx);
  return useMemo(() => [...records].map(([id, list]) => `${id}:${list.map((r) => r.grams).join('+')}`).join(','), [records]);
}

const COLOR = { ok: '#5b21b6', busy: '#6d28d9', warn: '#c2410c', out: '#be123c' } as const;
const HALO = '0 0 2px #fff, 0 0 2px #fff, 0 0 3px #fff, 0 0 3px #fff';

// 칸을 감싸는 상자(relative)의 오른쪽 끝에 얹는다. 칸 안에 넣지 않아 상품 글자의 크기·줄 맞춤에 영향이 없고, 탭은 아래 칸으로 지나간다.
// 손글씨가 있는 칸은 필기 층(ink-layer)이 data-inked를 붙여 숨긴다. 자리는 남겨 둔다: 숨은 숫자의 위치로도 겹치는지 다시 잰다.
export function ChipWeight({ item, fontPx }: { item: OrderItem; fontPx: number }) {
  const { records, shortages } = useContext(Ctx);
  const own = records.get(item.id);
  const weight = own ? boardWeightOf(item, own, shortages[item.id]) : null;
  if (!weight) return null;
  return (
    <span
      data-weight={item.id}
      className="pointer-events-none absolute right-[3px] top-1/2 z-[15] -translate-y-1/2 whitespace-nowrap font-extrabold tabular-nums data-[inked]:invisible"
      style={{ fontSize: weight.tone === 'busy' ? fontPx - 1.5 : fontPx, lineHeight: 1.3, color: COLOR[weight.tone], textShadow: HALO }}
    >
      {weight.text}
    </span>
  );
}
