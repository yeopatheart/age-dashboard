// 패드 화면의 글자 크기·격자 계산(순수 함수). 이름이 길어도 "…"로 자르지 않고 글자를 줄여서 끝까지 보이게 한다.

// 글자 하나가 차지하는 폭을 글자 크기(em)의 배수로 어림한다. 한글·한자는 1em, 숫자·영문은 더 좁다.
function emOf(char: string): number {
  const code = char.codePointAt(0) ?? 0;
  if (char === ' ') return 0.3;
  if (char === ',' || char === '.' || char === '·' || char === ':') return 0.35;
  if (code >= 0x30 && code <= 0x39) return 0.62;
  if (code < 0x2e80) return 0.62; // 영문·기호
  return 1;
}

// 굵은 글자 여유(8%)를 포함한 글자 폭(em).
export function estimateEm(text: string): number {
  let sum = 0;
  for (const ch of text) sum += emOf(ch);
  return sum * 1.08;
}

// 한 줄에 들어가는 가장 큰 글자 크기(px). min보다 작아지지는 않는다(그때는 줄바꿈 등으로 처리한다).
export function fitFontPx(text: string, availablePx: number, maxPx: number, minPx: number): number {
  const em = estimateEm(text);
  if (em <= 0) return maxPx;
  return Math.max(minPx, Math.min(maxPx, Math.floor(availablePx / em)));
}

export interface GridLayout {
  cols: number;
  rows: number;
  cellW: number;
  cellH: number;
}

// n칸을 W×H 영역에 놓을 때 칸이 가장 크게 보이는 열 수(최대 maxCols)를 고른다. aspect는 칸의 가로÷세로 기준 비율.
export function gridLayout(n: number, width: number, height: number, gap: number, aspect: number, maxCols = 8): GridLayout {
  let best: (GridLayout & { score: number }) | null = null;
  for (let cols = 1; cols <= Math.min(maxCols, Math.max(1, n)); cols += 1) {
    const rows = Math.ceil(Math.max(1, n) / cols);
    const cellW = (width - gap * (cols - 1)) / cols;
    const cellH = (height - gap * (rows - 1)) / rows;
    const score = Math.min(cellH, cellW / aspect);
    if (!best || score > best.score) best = { cols, rows, cellW, cellH, score };
  }
  const { cols, rows, cellW, cellH } = best as GridLayout;
  return { cols, rows, cellW, cellH };
}
