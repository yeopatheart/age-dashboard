'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { MIN_WEIGHT_G } from './weight-input';

// 저울이 보내는 값. 실제 저울이 연결되면(PR 5) 같은 모양을 돌려주는 훅으로 바꾼다.
export interface ScaleReading {
  connected: boolean;
  weightG: number; // 0이면 비어 있음
  stable: boolean; // 무게가 멈췄는지
}

// 이 값보다 가벼우면 생선이 아니라 영점 오차로 본다(저장하지 않는다).
export const ZERO_CHECK_G = MIN_WEIGHT_G;
// 올리고 나서 무게가 안정됐다고 보기까지의 시간(시험값. 실제 저울의 출력 방식을 받으면 정한다).
const SETTLE_MS = 1200;

export interface FakeScale extends ScaleReading {
  put: (grams: number) => void; // 생선을 올린다(잠시 뒤 안정됨)
  remove: () => void; // 내린다
  setConnected: (on: boolean) => void;
}

// 저울이 없을 때 화면을 시험하는 가짜 저울. 시험 도구 버튼으로만 움직인다.
export function useFakeScale(): FakeScale {
  const [reading, setReading] = useState<ScaleReading>({ connected: true, weightG: 0, stable: false });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clear = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => clear, []);

  const put = useCallback((grams: number) => {
    clear();
    setReading((r) => ({ ...r, weightG: grams, stable: false }));
    timer.current = setTimeout(() => setReading((r) => (r.weightG === grams ? { ...r, stable: true } : r)), SETTLE_MS);
  }, []);
  const remove = useCallback(() => {
    clear();
    setReading((r) => ({ ...r, weightG: 0, stable: false }));
  }, []);
  const setConnected = useCallback((on: boolean) => {
    clear();
    setReading({ connected: on, weightG: 0, stable: false });
  }, []);

  return { ...reading, put, remove, setConnected };
}
