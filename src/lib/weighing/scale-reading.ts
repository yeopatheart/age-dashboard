// 저울(에이앤디 NEW FA-150Ki plus)이 보내는 줄을 무게로 읽고, 언제 "무게가 정해졌다"고 볼지 정하는 순수 함수들.
// 줄 형식(설명서 10.1, 2026-12-23 실기 확인): "ST,+00000.54 kg" — ST 안정, US 흔들리는 중, OL 너무 무거움.
import { MIN_WEIGHT_G } from './weight-input.ts';

// 이 값보다 가벼우면 생선이 아니라 영점 오차로 본다(저장하지 않는다).
export const ZERO_CHECK_G = MIN_WEIGHT_G;
// 안정(ST)인 같은 무게가 이만큼 이어지면 무게가 정해진 것으로 본다(시작값. 현장에서 조정한다).
export const SETTLE_MS = 500;
// 저울 눈금(가벼운 쪽 e=0.02kg). 정해진 무게에서 한 눈금 흔들리는 것은 같은 무게로 본다(라벨이 또 나오지 않게).
export const SCALE_STEP_G = 20;

export interface ScaleLine {
  stable: boolean;
  grams: number | null; // null이면 너무 무거워서 값이 없다(OL)
}

/** 저울이 보낸 한 줄을 읽는다. 형식이 조금이라도 다르면(깨진 줄, 개수 세기 모드) null. */
export function parseScaleLine(line: string): ScaleLine | null {
  const m = /^(ST|US|OL),([+-]\d{5}\.\d{2}) kg$/.exec(line);
  if (!m) return null;
  if (m[1] === 'OL') return { stable: false, grams: null };
  return { stable: m[1] === 'ST', grams: Math.round(Number(m[2]) * 1000) };
}

export interface ScaleState {
  liveG: number; // 지금 저울에 보이는 무게(음수는 0)
  sameG: number | null; // 안정인 채로 이어지는 무게
  sameSince: number; // 그 무게가 시작된 때(ms)
  settledG: number | null; // 정해진 무게. 저울이 빌 때까지 남는다
  used: boolean; // 이미 담은 생선이 아직 저울에 있다: 내릴 때까지 무시한다
}

export const EMPTY_SCALE: ScaleState = { liveG: 0, sameG: null, sameSince: 0, settledG: null, used: false };

// settle: 무게가 정해졌다(라벨을 뽑는다) · lift: 정해진 생선을 담기 전에 내렸다(그 무게로 담는다)
export type ScaleEvent = { type: 'settle' | 'lift'; grams: number };

/** 저울 한 줄을 받아 다음 상태와 일어난 일을 돌려준다. */
export function stepScale(state: ScaleState, line: ScaleLine, now: number): { state: ScaleState; event: ScaleEvent | null } {
  if (line.grams === null) return { state: { ...state, sameG: null }, event: null };
  const liveG = Math.max(0, line.grams);
  if (liveG < ZERO_CHECK_G) {
    const lifted = state.settledG !== null && !state.used ? state.settledG : null;
    return { state: { ...EMPTY_SCALE, liveG }, event: lifted === null ? null : { type: 'lift', grams: lifted } };
  }
  if (!line.stable) return { state: { ...state, liveG, sameG: null }, event: null };
  if (state.sameG !== liveG) return { state: { ...state, liveG, sameG: liveG, sameSince: now }, event: null };
  const next = { ...state, liveG };
  if (state.used || now - state.sameSince < SETTLE_MS) return { state: next, event: null };
  if (state.settledG !== null && Math.abs(state.settledG - liveG) <= SCALE_STEP_G) return { state: next, event: null };
  return { state: { ...next, settledG: liveG }, event: { type: 'settle', grams: liveG } };
}

/** 담은 뒤: 생선이 아직 저울에 있으면 내릴 때까지 무시한다. */
export const spend = (state: ScaleState): ScaleState => (state.liveG >= ZERO_CHECK_G ? { ...state, used: true } : state);

/** 되돌린 뒤: 그 생선이 아직 저울에 있으면 다시 잰 것으로 본다. */
export const takeBack = (state: ScaleState): ScaleState => ({ ...state, used: false });

/** 화면에 보일 값: 정해졌으면 그 무게, 아니면 지금 무게. 이미 담은 생선은 비어 있는 것으로 보인다. */
export function shownOf(state: ScaleState): { weightG: number; stable: boolean } {
  if (state.used) return { weightG: 0, stable: false };
  return state.settledG !== null ? { weightG: state.settledG, stable: true } : { weightG: state.liveG, stable: false };
}
