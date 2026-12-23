// 생선 라벨(상품·무게·측정일시)을 캔버스에 그린다. 브라우저에서만 쓴다.
// 크기·항목·글자 크기·정렬은 "라벨 설정 > 생선 라벨" 설정(label-settings.ts)을 따른다. 미리보기와 출력이 같은 이 함수를 쓴다.

import { weighLabelLayout, type RowKind, type WeighLabelSettings } from './label-settings';
import { labelPixelSize } from './tspl';

export interface FishLabelContent {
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

/** 캔버스 크기를 라벨 크기에 맞추고 흰 바탕에 검정으로 그린다. 크기와 테두리가 차지하는 폭(점)을 돌려준다. 글자가 안쪽 폭보다 넓으면 그 줄만 줄여서 넣는다. */
export function drawFishLabel(canvas: HTMLCanvasElement, settings: WeighLabelSettings, content: FishLabelContent): { width: number; height: number; frameDots: number } {
  const { width, height } = labelPixelSize(settings);
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('캔버스를 쓸 수 없어요');

  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#000';
  ctx.strokeStyle = '#000';

  const layout = weighLabelLayout(settings, width, height);
  if (layout.borderPx > 0) {
    ctx.lineWidth = layout.borderPx;
    ctx.strokeRect(layout.borderPx, layout.borderPx, width - layout.borderPx * 2, height - layout.borderPx * 2);
  }

  const textOf: Record<RowKind, string> = {
    product: content.product,
    weight: `${content.weightG.toLocaleString('en-US')}g`,
    time: `${formatMeasuredAt(content.measuredAt)} 측정`,
  };
  ctx.textBaseline = 'alphabetic';
  for (const row of layout.rows) {
    ctx.textAlign = row.align;
    ctx.font = `${row.weight} ${row.fontPx}px ${FONT_FAMILY}`;
    const text = textOf[row.kind];
    const w = ctx.measureText(text).width;
    if (w > layout.innerWidth) ctx.font = `${row.weight} ${Math.max(8, Math.floor((row.fontPx * layout.innerWidth) / w))}px ${FONT_FAMILY}`;
    ctx.fillText(text, row.x, row.baselineY);
  }
  return { width, height, frameDots: Math.ceil(layout.borderPx * 1.5) }; // 선의 가운데가 가장자리에서 borderPx만큼 안쪽에 있다
}
