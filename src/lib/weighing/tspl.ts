// 계량대 패드의 생선 라벨을 라벨 프린터(TSPL 명령어)로 보내기 위한 순수 함수 모음.
// 브라우저·블루투스에 의존하지 않는다 — 테스트는 src/lib/weighing-tspl.test.ts.
// 한글은 프린터 내장 글꼴에 없을 수 있어서 라벨을 그림(BITMAP)으로 만들어 보낸다. 블루투스가 느려서(실측 1초에 몇 KB) 흰 여백은 빼고 글자가 있는 자리만 보낸다.

export interface LabelSpec {
  widthMm: number;
  heightMm: number;
  dpi: number;
  /** 라벨 사이 간격(mm). 연속지(간격 없음)면 0. */
  gapMm: number;
}

// 생선에 붙이는 라벨: 100×50mm, 203dpi (2026-12-18 확정).
export const DEFAULT_LABEL_SPEC: LabelSpec = { widthMm: 100, heightMm: 50, dpi: 203, gapMm: 2 };

export interface JobOptions {
  /** TSPL DIRECTION. 라벨이 뒤집혀 나오면 바꾼다. */
  direction?: 0 | 1;
  copies?: number;
  /** 라벨 가장자리에 그린 테두리가 차지하는 점 수. 없으면 0. 테두리는 여백을 둘러싸고 있어서 따로 잘라야 한다. */
  frameDots?: number;
}

export interface PackedBitmap {
  /** 한 줄의 바이트 수(가로 점 수 ÷ 8, 올림). */
  widthBytes: number;
  height: number;
  data: Uint8Array;
  /** 모두 흰색인 바이트의 값. */
  blank: number;
}

export function mmToDots(mm: number, dpi: number): number {
  return Math.round((mm * dpi) / 25.4);
}

/** 그림으로 그릴 크기(점). 한 줄이 바이트 단위라서 가로는 8의 배수로 올린다. */
export function labelPixelSize(spec: LabelSpec): { width: number; height: number } {
  return {
    width: Math.ceil(mmToDots(spec.widthMm, spec.dpi) / 8) * 8,
    height: mmToDots(spec.heightMm, spec.dpi),
  };
}

/**
 * 캔버스의 RGBA 픽셀을 1비트 흑백으로 묶는다(왼쪽 점이 바이트의 맨 앞 비트).
 * 기본은 TSPL BITMAP 규칙으로 알려진 "검정 = 0, 흰색 = 1". 프린터가 반대로 찍으면 invert를 켠다.
 * 투명한 픽셀은 흰 종이 위에 놓은 것으로 계산한다.
 */
export function packBitmap(
  rgba: ArrayLike<number>,
  width: number,
  height: number,
  opts: { invert?: boolean; threshold?: number } = {},
): PackedBitmap {
  const invert = opts.invert ?? false;
  const threshold = opts.threshold ?? 160;
  const widthBytes = Math.ceil(width / 8);
  const data = new Uint8Array(widthBytes * height);
  for (let y = 0; y < height; y++) {
    for (let bx = 0; bx < widthBytes; bx++) {
      let byte = 0;
      for (let bit = 0; bit < 8; bit++) {
        const x = bx * 8 + bit;
        let black = false; // 가로 끝을 넘는 자리는 흰색
        if (x < width) {
          const i = (y * width + x) * 4;
          const a = rgba[i + 3] / 255;
          const r = rgba[i] * a + 255 * (1 - a);
          const g = rgba[i + 1] * a + 255 * (1 - a);
          const b = rgba[i + 2] * a + 255 * (1 - a);
          black = 0.299 * r + 0.587 * g + 0.114 * b < threshold;
        }
        const one = invert ? black : !black;
        if (one) byte |= 0x80 >> bit;
      }
      data[y * widthBytes + bx] = byte;
    }
  }
  return { widthBytes, height, data, blank: invert ? 0x00 : 0xff };
}

const ascii = (text: string) => new TextEncoder().encode(text);

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

function header(spec: LabelSpec, opts: JobOptions): string {
  return (
    `SIZE ${spec.widthMm} mm,${spec.heightMm} mm\r\n` +
    `GAP ${spec.gapMm} mm,0 mm\r\n` +
    `DIRECTION ${opts.direction ?? 1}\r\n` +
    `CLS\r\n`
  );
}

/** 그림에서 잘라 낸 네모. 가로는 바이트(8점), 세로는 점 단위이고 끝(x1·y1)은 포함하지 않는다. */
export interface InkBlock {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

// 네모 하나를 더 보낼 때 드는 명령 글자 수(약 30바이트). 이보다 많이 아낄 수 있는 여백에서만 나눈다.
const BLOCK_COST = 32;

/** 잉크가 있는 자리만 남긴 네모들. 흰 줄과 흰 칸에서 나누기를 되풀이한다. 네모 밖은 모두 흰색이다. */
export function inkBlocks(bitmap: PackedBitmap, frameDots = 0): InkBlock[] {
  const { widthBytes, height, data } = bitmap;
  // 테두리가 있으면 네 변과 안쪽을 따로 본다(가장자리까지 잉크가 있어서 그대로는 여백을 못 뺀다).
  const fx = Math.min(Math.ceil(frameDots / 8), widthBytes >> 1);
  const fy = Math.min(frameDots, height >> 1);
  const parts: InkBlock[] = [
    { x0: 0, x1: widthBytes, y0: 0, y1: fy },
    { x0: 0, x1: fx, y0: fy, y1: height - fy },
    { x0: fx, x1: widthBytes - fx, y0: fy, y1: height - fy },
    { x0: widthBytes - fx, x1: widthBytes, y0: fy, y1: height - fy },
    { x0: 0, x1: widthBytes, y0: height - fy, y1: height },
  ];
  const blank = bitmap.blank;
  const rowEmpty = (b: InkBlock, y: number): boolean => {
    for (let x = b.x0; x < b.x1; x++) if (data[y * widthBytes + x] !== blank) return false;
    return true;
  };
  const colEmpty = (b: InkBlock, x: number): boolean => {
    for (let y = b.y0; y < b.y1; y++) if (data[y * widthBytes + x] !== blank) return false;
    return true;
  };
  // 한 방향으로 훑어 잉크가 있는 구간들을 찾는다. 사이의 흰 구간이 minGap보다 짧으면 나누지 않는다.
  const spans = (from: number, to: number, empty: (i: number) => boolean, minGap: number): [number, number][] => {
    const out: [number, number][] = [];
    for (let i = from; i < to; i++) {
      if (empty(i)) continue;
      const last = out[out.length - 1];
      if (last && i - last[1] < minGap) last[1] = i + 1;
      else out.push([i, i + 1]);
    }
    return out;
  };
  const cut = (b: InkBlock): InkBlock[] => {
    if (b.x0 >= b.x1 || b.y0 >= b.y1) return [];
    const rows = spans(b.y0, b.y1, (y) => rowEmpty(b, y), Math.ceil(BLOCK_COST / (b.x1 - b.x0)));
    const byRow = rows.map(([y0, y1]) => ({ ...b, y0, y1 }));
    const next = byRow.flatMap((r) => spans(r.x0, r.x1, (x) => colEmpty(r, x), Math.ceil(BLOCK_COST / (r.y1 - r.y0))).map(([x0, x1]) => ({ ...r, x0, x1 })));
    const same = next.length === 1 && next[0].x0 === b.x0 && next[0].x1 === b.x1 && next[0].y0 === b.y0 && next[0].y1 === b.y1;
    return same ? next : next.flatMap(cut);
  };
  return parts.flatMap(cut);
}

function blockData(bitmap: PackedBitmap, b: InkBlock): Uint8Array {
  const w = b.x1 - b.x0;
  const out = new Uint8Array(w * (b.y1 - b.y0));
  for (let y = b.y0; y < b.y1; y++) out.set(bitmap.data.subarray(y * bitmap.widthBytes + b.x0, y * bitmap.widthBytes + b.x1), (y - b.y0) * w);
  return out;
}

/** 한 장 출력하는 명령 + 그림 데이터(글자가 있는 자리만). */
export function buildTsplImageJob(spec: LabelSpec, bitmap: PackedBitmap, opts: JobOptions = {}): Uint8Array {
  return concat([
    ascii(header(spec, opts)),
    ...inkBlocks(bitmap, opts.frameDots).flatMap((b) => [ascii(`BITMAP ${b.x0 * 8},${b.y0},${b.x1 - b.x0},${b.y1 - b.y0},0,`), blockData(bitmap, b), ascii('\r\n')]),
    ascii(`PRINT ${opts.copies ?? 1},1\r\n`),
  ]);
}

// 프린터 내장 글꼴("3")은 영문·숫자만 확실하다. 한글 등은 물음표로 바꿔 글자 깨짐과 명령 오류를 막는다.
const toAsciiText = (s: string) => s.replace(/["\\]/g, "'").replace(/[^\x20-\x7e]/g, '?');

/** 영문·숫자만 찍는 시험 라벨(프린터가 TSPL을 알아듣는지, 크기·방향이 맞는지 보려고). */
export function buildTsplTextJob(spec: LabelSpec, lines: string[], opts: JobOptions = {}): Uint8Array {
  const rows = lines.map((line, i) => `TEXT 30,${30 + i * 44},"3",0,1,1,"${toAsciiText(line)}"\r\n`).join('');
  return ascii(header(spec, opts) + rows + `PRINT ${opts.copies ?? 1},1\r\n`);
}

/** 직접 쓴 명령 글을 보낼 바이트로. 줄바꿈은 CRLF로 맞추고 끝에 CRLF를 붙인다. */
export function encodeRawCommand(text: string): Uint8Array {
  const body = text.replace(/\r\n|\r|\n/g, '\r\n');
  return ascii(body.endsWith('\r\n') ? body : body + '\r\n');
}

/** 블루투스로 나눠 보낼 조각(한 번에 보낼 수 있는 크기가 작아서). */
export function chunkBytes(data: Uint8Array, size: number): Uint8Array[] {
  if (!Number.isInteger(size) || size < 1) throw new Error('조각 크기는 1 이상의 정수여야 해요');
  const out: Uint8Array[] = [];
  for (let at = 0; at < data.length; at += size) out.push(data.slice(at, at + size));
  return out;
}
