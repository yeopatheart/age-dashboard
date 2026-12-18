// 시험 라벨(상품·무게·측정일시)을 캔버스에 그린다. 브라우저에서만 쓴다.
// 실제 계량 라벨의 모양은 정해지는 대로 이 함수를 바꾼다(PR 6). 여기서는 한글과 큰 숫자가 선명하게 찍히는지 본다.

import { labelPixelSize, type LabelSpec } from './tspl';

export interface TestLabelContent {
  product: string;
  weightG: number;
  measuredAt: Date;
}

const FONT_FAMILY = '"Noto Sans KR", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';

export function formatMeasuredAt(d: Date): string {
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${d.getMonth() + 1}/${d.getDate()} ${hh}:${mm}`;
}

/** 글꼴이 아직 내려받아지지 않았으면 글자가 다른 글꼴로 그려지므로, 그리기 전에 쓸 글자 조각을 불러온다. */
export async function loadLabelFont(sample: string): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return;
  await Promise.all([document.fonts.load(`800 60px ${FONT_FAMILY}`, sample), document.fonts.load(`500 30px ${FONT_FAMILY}`, sample)]);
}

/** 캔버스 크기를 라벨 크기에 맞추고 흰 바탕에 검정으로 그린다. 크기(점)를 돌려준다. */
export function drawTestLabel(canvas: HTMLCanvasElement, spec: LabelSpec, content: TestLabelContent): { width: number; height: number } {
  const { width, height } = labelPixelSize(spec);
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('캔버스를 쓸 수 없어요');

  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#000';
  ctx.strokeStyle = '#000';
  ctx.lineWidth = Math.max(2, Math.round(height / 100));
  ctx.strokeRect(ctx.lineWidth, ctx.lineWidth, width - ctx.lineWidth * 2, height - ctx.lineWidth * 2);

  const left = Math.round(width * 0.05);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  ctx.font = `800 ${Math.round(height * 0.22)}px ${FONT_FAMILY}`;
  ctx.fillText(content.product, left, Math.round(height * 0.3));

  ctx.font = `800 ${Math.round(height * 0.36)}px ${FONT_FAMILY}`;
  ctx.fillText(`${content.weightG.toLocaleString('en-US')}g`, left, Math.round(height * 0.72));

  ctx.font = `500 ${Math.round(height * 0.12)}px ${FONT_FAMILY}`;
  ctx.fillText(`${formatMeasuredAt(content.measuredAt)} 측정`, left, Math.round(height * 0.92));

  return { width, height };
}
