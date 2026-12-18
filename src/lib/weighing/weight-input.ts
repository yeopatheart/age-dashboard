// 저울을 못 쓸 때 무게를 손으로 넣는 숫자 패드의 입력 규칙(g 단위 정수).

export type PadKey = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | 'back' | 'clear';

// 이 값보다 가벼우면 생선이 아니라 영점 오차나 잘못 누른 값으로 본다(저울 값은 저장하지 않고, 손으로 넣은 값은 확인을 묻는다).
export const MIN_WEIGHT_G = 30;
export const MAX_DIGITS = 5; // 99,999g까지

export function pressKey(value: string, key: PadKey): string {
  if (key === 'clear') return '';
  if (key === 'back') return value.slice(0, -1);
  if (value === '' && key === '0') return ''; // 맨 앞의 0은 무시한다
  if (value.length >= MAX_DIGITS) return value;
  return value + key;
}

export const gramsOf = (value: string): number => (value === '' ? 0 : Number(value));

// 담을 수 있는 값인지: 0보다 커야 한다.
export const isEnterable = (value: string): boolean => gramsOf(value) > 0;

// 너무 가벼워 보이는 값이면 확인을 묻는다(막지는 않는다).
export const looksTooLight = (value: string): boolean => isEnterable(value) && gramsOf(value) < MIN_WEIGHT_G;
