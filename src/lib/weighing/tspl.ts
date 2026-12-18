// 계량대 패드의 생선 라벨을 라벨 프린터(TSPL 명령어)로 보내기 위한 순수 함수 모음.
// 브라우저·블루투스에 의존하지 않는다 — 테스트는 src/lib/weighing-tspl.test.ts.
// 한글은 프린터 내장 글꼴에 없을 수 있어서 라벨 전체를 그림(BITMAP)으로 만들어 보낸다.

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
}

export interface PackedBitmap {
  /** 한 줄의 바이트 수(가로 점 수 ÷ 8, 올림). */
  widthBytes: number;
  height: number;
  data: Uint8Array;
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
  return { widthBytes, height, data };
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

/** 한 장 출력하는 명령 + 그림 데이터. */
export function buildTsplImageJob(spec: LabelSpec, bitmap: PackedBitmap, opts: JobOptions = {}): Uint8Array {
  return concat([
    ascii(header(spec, opts) + `BITMAP 0,0,${bitmap.widthBytes},${bitmap.height},0,`),
    bitmap.data,
    ascii(`\r\nPRINT ${opts.copies ?? 1},1\r\n`),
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
