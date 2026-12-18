// 생선 라벨(상품·무게·측정일시) 설정: 형식, 기본값, 값 보정, 글자 위치 계산. 화면·DB 없이 돌아가는 순수 함수만 둔다.
// 저장은 app_settings의 `weighLabel` 키 하나(JSON). 테스트: src/lib/weighing-label-settings.test.ts.
// 다른 모듈의 값을 가져오지 않는다(테스트가 `.ts` 확장자 없이 못 읽는 모듈을 물지 않게). 타입만 가져온다.
import type { LabelSpec } from './tspl';

export const WEIGH_LABEL_KEY = 'weighLabel';

export type SizeStep = 'small' | 'normal' | 'large';
export type LabelAlign = 'left' | 'center';
export type RowKind = 'product' | 'weight' | 'time';

export const SIZE_STEPS: SizeStep[] = ['small', 'normal', 'large'];
export const SIZE_STEP_NAMES: Record<SizeStep, string> = { small: '작게', normal: '보통', large: '크게' };
export const ROW_KINDS: RowKind[] = ['product', 'weight', 'time'];
export const ROW_NAMES: Record<RowKind, string> = { product: '상품 이름', weight: '무게', time: '측정 일시' };
export const DPI_CHOICES = [203, 300] as const;

export interface WeighLabelSettings extends LabelSpec {
  /** 가장자리에서 글자까지 안쪽 여백(mm). 라벨지 받침이 없어 왼쪽이 밀릴 때 늘린다. */
  marginMm: number;
  align: LabelAlign;
  border: boolean;
  showProduct: boolean;
  showWeight: boolean;
  showTime: boolean;
  productSize: SizeStep;
  weightSize: SizeStep;
  timeSize: SizeStep;
  /** 프린터가 검정·흰색을 반대로 찍으면 켠다(TSPL BITMAP 기본은 검정=0). */
  invert: boolean;
  /** 라벨이 거꾸로 나오면 켠다. */
  flip: boolean;
}

// 기본값 = 2026-12-18 아이폰 실기 출력에서 확인한 모양(100×50mm, 203dpi, 글자 비율 보통).
export const DEFAULT_WEIGH_LABEL: WeighLabelSettings = {
  widthMm: 100,
  heightMm: 50,
  dpi: 203,
  gapMm: 2,
  marginMm: 3,
  align: 'left',
  border: false,
  showProduct: true,
  showWeight: true,
  showTime: true,
  productSize: 'normal',
  weightSize: 'normal',
  timeSize: 'normal',
  invert: false,
  flip: false,
};

const clampStep = (value: unknown, min: number, max: number, step: number, fallback: number): number => {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n / step) * step));
};
const pickBool = (value: unknown, fallback: boolean): boolean => (typeof value === 'boolean' ? value : fallback);
const pickStep = (value: unknown, fallback: SizeStep): SizeStep => (SIZE_STEPS.includes(value as SizeStep) ? (value as SizeStep) : fallback);

/** 저장된 값(무엇이 들어 있든)을 쓸 수 있는 설정으로 만든다. 잘못된 값은 기본값, 범위를 벗어난 값은 범위 안으로. 보일 항목이 하나도 없으면 무게를 켠다. */
export function normalizeWeighLabel(value: unknown): WeighLabelSettings {
  const v = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>;
  const d = DEFAULT_WEIGH_LABEL;
  const dpi = Number(v.dpi);
  const out: WeighLabelSettings = {
    widthMm: clampStep(v.widthMm, 20, 120, 1, d.widthMm),
    heightMm: clampStep(v.heightMm, 15, 300, 1, d.heightMm),
    dpi: (DPI_CHOICES as readonly number[]).includes(dpi) ? dpi : d.dpi,
    gapMm: clampStep(v.gapMm, 0, 10, 1, d.gapMm),
    marginMm: clampStep(v.marginMm, 0, 10, 0.5, d.marginMm),
    align: v.align === 'center' ? 'center' : 'left',
    border: pickBool(v.border, d.border),
    showProduct: pickBool(v.showProduct, d.showProduct),
    showWeight: pickBool(v.showWeight, d.showWeight),
    showTime: pickBool(v.showTime, d.showTime),
    productSize: pickStep(v.productSize, d.productSize),
    weightSize: pickStep(v.weightSize, d.weightSize),
    timeSize: pickStep(v.timeSize, d.timeSize),
    invert: pickBool(v.invert, d.invert),
    flip: pickBool(v.flip, d.flip),
  };
  if (!out.showProduct && !out.showWeight && !out.showTime) out.showWeight = true;
  return out;
}

/** TSPL DIRECTION: 기본 1(실기 확인), 거꾸로 출력이면 0. */
export const printDirection = (s: Pick<WeighLabelSettings, 'flip'>): 0 | 1 => (s.flip ? 0 : 1);

// ───────── 글자 위치 ─────────

// 글자 크기(안쪽 높이에 대한 비율). "보통"은 실기에서 확인한 모양과 같다.
const FONT_RATIO: Record<RowKind, Record<SizeStep, number>> = {
  product: { small: 0.17, normal: 0.22, large: 0.28 },
  weight: { small: 0.29, normal: 0.36, large: 0.45 },
  time: { small: 0.1, normal: 0.12, large: 0.15 },
};
const MAX_FILL = 0.92; // 글자 높이의 합이 안쪽 높이의 이 비율을 넘으면 모두 같은 비율로 줄인다(줄 사이 간격을 남긴다)
const BASELINE = 0.85; // 글자 높이 안에서 기준선 위치(한글·숫자 윗선부터 g 아랫획까지가 글자 높이 하나에 들어온다)

export interface LabelRow {
  kind: RowKind;
  fontPx: number;
  baselineY: number;
  x: number;
  align: LabelAlign;
  /** 글꼴 굵기. */
  weight: 500 | 800;
}

export interface LabelLayout {
  rows: LabelRow[];
  /** 안쪽 여백(점). 테두리가 있으면 2mm 이상으로 올려 글자가 선에 닿지 않게 한다. */
  marginPx: number;
  innerWidth: number;
  /** 테두리 선 굵기(점). 테두리가 없으면 0. */
  borderPx: number;
}

const mmToDots = (mm: number, dpi: number): number => Math.round((mm * dpi) / 25.4);

/** 보일 항목을 위에서 아래로 같은 간격으로 놓는다. width·height는 그림 크기(점). */
export function weighLabelLayout(s: WeighLabelSettings, width: number, height: number): LabelLayout {
  const marginMm = s.border ? Math.max(s.marginMm, 2) : s.marginMm;
  const marginPx = mmToDots(marginMm, s.dpi);
  const borderPx = s.border ? Math.max(2, Math.round(height / 100)) : 0;
  const innerWidth = Math.max(1, width - marginPx * 2);
  const innerHeight = Math.max(1, height - marginPx * 2);

  const visible: { kind: RowKind; step: SizeStep }[] = [];
  if (s.showProduct) visible.push({ kind: 'product', step: s.productSize });
  if (s.showWeight) visible.push({ kind: 'weight', step: s.weightSize });
  if (s.showTime) visible.push({ kind: 'time', step: s.timeSize });

  const raw = visible.map((r) => innerHeight * FONT_RATIO[r.kind][r.step]);
  const total = raw.reduce((a, b) => a + b, 0);
  const shrink = total > innerHeight * MAX_FILL ? (innerHeight * MAX_FILL) / total : 1;
  const fonts = raw.map((f) => Math.max(8, Math.round(f * shrink)));
  const used = fonts.reduce((a, b) => a + b, 0);
  const gap = (innerHeight - used) / (visible.length + 1);

  let cursor = marginPx + gap;
  const rows: LabelRow[] = visible.map((r, i) => {
    const fontPx = fonts[i];
    const baselineY = Math.round(cursor + fontPx * BASELINE);
    cursor += fontPx + gap;
    return {
      kind: r.kind,
      fontPx,
      baselineY,
      x: s.align === 'center' ? Math.round(width / 2) : marginPx,
      align: s.align,
      weight: r.kind === 'time' ? 500 : 800,
    };
  });
  return { rows, marginPx, innerWidth, borderPx };
}
