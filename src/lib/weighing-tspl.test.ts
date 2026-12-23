import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_LABEL_SPEC,
  buildTsplImageJob,
  buildTsplTextJob,
  chunkBytes,
  encodeRawCommand,
  inkBlocks,
  labelPixelSize,
  mmToDots,
  packBitmap,
} from './weighing/tspl.ts';

const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

// RGBA 픽셀 만들기: 'B'=검정, 'W'=흰색, 'T'=투명
function pixels(rows: string[]): { rgba: Uint8Array; width: number; height: number } {
  const width = rows[0].length;
  const rgba = new Uint8Array(width * rows.length * 4);
  rows.forEach((row, y) => {
    [...row].forEach((c, x) => {
      const i = (y * width + x) * 4;
      const v = c === 'B' ? 0 : 255;
      rgba.set([v, v, v, c === 'T' ? 0 : 255], i);
    });
  });
  return { rgba, width, height: rows.length };
}

test('100×50mm 203dpi 라벨은 799×400점이고 가로는 8의 배수 800으로 올린다', () => {
  assert.equal(mmToDots(100, 203), 799);
  assert.equal(mmToDots(50, 203), 400);
  assert.deepEqual(labelPixelSize(DEFAULT_LABEL_SPEC), { width: 800, height: 400 });
});

test('검정=0·흰색=1로 묶고 왼쪽 점이 맨 앞 비트다', () => {
  const { rgba, width, height } = pixels(['BWWWWWWW', 'WBBBBBBB']);
  const out = packBitmap(rgba, width, height);
  assert.equal(out.widthBytes, 1);
  assert.deepEqual([...out.data], [0b01111111, 0b10000000]);
});

test('invert를 켜면 비트가 반대다', () => {
  const { rgba, width, height } = pixels(['BWWWWWWW']);
  assert.deepEqual([...packBitmap(rgba, width, height, { invert: true }).data], [0b10000000]);
});

test('가로가 8의 배수가 아니면 남는 자리는 흰색으로 채운다', () => {
  const { rgba, width, height } = pixels(['BBB']);
  assert.deepEqual([...packBitmap(rgba, width, height).data], [0b00011111]);
  assert.deepEqual([...packBitmap(rgba, width, height, { invert: true }).data], [0b11100000]);
});

test('투명한 픽셀은 흰색, 중간 회색은 기준값으로 나눈다', () => {
  const rgba = new Uint8Array([
    0, 0, 0, 0, // 투명 → 흰색
    100, 100, 100, 255, // 어두운 회색 → 검정
    200, 200, 200, 255, // 밝은 회색 → 흰색
  ]);
  const out = packBitmap(rgba, 3, 1);
  assert.equal(out.data[0] >> 5, 0b101);
});

test('그림 출력 명령: 크기·간격·방향·BITMAP 머리와 PRINT 끝, 데이터 길이', () => {
  const { rgba, width, height } = pixels(['BWWWWWWW', 'WBBBBBBB']);
  const bitmap = packBitmap(rgba, width, height);
  const job = buildTsplImageJob(DEFAULT_LABEL_SPEC, bitmap);
  const head = 'SIZE 100 mm,50 mm\r\nGAP 2 mm,0 mm\r\nDIRECTION 1\r\nCLS\r\nBITMAP 0,0,1,2,0,';
  const tail = '\r\nPRINT 1,1\r\n';
  assert.equal(job.length, head.length + bitmap.data.length + tail.length);
  assert.equal(text(job.slice(0, head.length)), head);
  assert.deepEqual([...job.slice(head.length, head.length + 2)], [0b01111111, 0b10000000]);
  assert.equal(text(job.slice(job.length - tail.length)), tail);
});

// 명령에 든 그림들을 흰 종이에 다시 찍어, 원래 그림과 같은지 본다.
function replay(job: Uint8Array, widthBytes: number, height: number, blank: number): Uint8Array {
  const paper = new Uint8Array(widthBytes * height).fill(blank);
  let at = text(job).indexOf('CLS\r\n') + 5;
  for (;;) {
    const m = /^BITMAP (\d+),(\d+),(\d+),(\d+),0,/.exec(new TextDecoder('latin1').decode(job.slice(at, at + 40)));
    if (!m) break;
    const [x, y, w, h] = m.slice(1).map(Number);
    at += m[0].length;
    for (let r = 0; r < h; r++) paper.set(job.slice(at + r * w, at + (r + 1) * w), (y + r) * widthBytes + x / 8);
    at += w * h + 2;
  }
  assert.equal(text(job.slice(at)), 'PRINT 1,1\r\n');
  return paper;
}

// 글자 세 줄이 있는 800×400 라벨을 흉내 낸 그림(테두리 선택)
function fakeLabel(frameDots: number, invert: boolean) {
  const width = 800;
  const height = 400;
  const rgba = new Uint8Array(width * height * 4).fill(255);
  const dot = (x: number, y: number) => rgba.set([0, 0, 0, 255], (y * width + x) * 4);
  for (const [x0, y0, w, h] of [[24, 40, 290, 70], [24, 160, 150, 100], [200, 190, 90, 95], [24, 330, 270, 36]]) {
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) if ((x * 7 + y * 3) % 5 < 2) dot(x, y);
  }
  for (let d = 2; d < frameDots; d++) {
    for (let x = 2; x < width - 2; x++) [d, height - 1 - d].forEach((y) => dot(x, y));
    for (let y = 2; y < height - 2; y++) [d, width - 1 - d].forEach((x) => dot(x, y));
  }
  return packBitmap(rgba, width, height, { invert });
}

test('흰 여백을 빼고 보내도 찍히는 그림은 같고, 보내는 양은 크게 준다', () => {
  for (const [frame, invert] of [[0, false], [0, true], [6, false], [6, true]] as const) {
    const bitmap = fakeLabel(frame, invert);
    const job = buildTsplImageJob(DEFAULT_LABEL_SPEC, bitmap, { frameDots: frame });
    assert.deepEqual(replay(job, bitmap.widthBytes, bitmap.height, bitmap.blank), bitmap.data);
    assert.ok(job.length < bitmap.data.length * 0.3, `${job.length}바이트`);
  }
});

test('빈 라벨은 그림 없이 나간다', () => {
  const bitmap = packBitmap(new Uint8Array(16 * 4 * 4), 16, 4);
  assert.deepEqual(inkBlocks(bitmap), []);
  assert.match(text(buildTsplImageJob(DEFAULT_LABEL_SPEC, bitmap)), /CLS\r\nPRINT 1,1\r\n$/);
});

test('방향과 장수 옵션이 명령에 들어간다', () => {
  const bitmap = packBitmap(new Uint8Array(8 * 4), 8, 1);
  const s = text(buildTsplImageJob(DEFAULT_LABEL_SPEC, bitmap, { direction: 0, copies: 2 }));
  assert.match(s, /DIRECTION 0\r\n/);
  assert.match(s, /PRINT 2,1\r\n$/);
});

test('글자 시험 라벨: 한글·따옴표는 바꾸고 줄마다 위치를 내린다', () => {
  const s = text(buildTsplTextJob(DEFAULT_LABEL_SPEC, ['TEST 1', '활전갱이 "A"']));
  assert.match(s, /TEXT 30,30,"3",0,1,1,"TEST 1"\r\n/);
  assert.match(s, /TEXT 30,74,"3",0,1,1,"\?\?\?\? 'A'"\r\n/);
  assert.match(s, /PRINT 1,1\r\n$/);
});

test('직접 쓴 명령은 줄바꿈을 CRLF로 맞추고 끝에 CRLF를 붙인다', () => {
  assert.equal(text(encodeRawCommand('CLS\nPRINT 1,1')), 'CLS\r\nPRINT 1,1\r\n');
  assert.equal(text(encodeRawCommand('CLS\r\n')), 'CLS\r\n');
});

test('조각 나누기: 마지막 조각만 짧고 합치면 원래와 같다', () => {
  const data = Uint8Array.from({ length: 10 }, (_, i) => i);
  const chunks = chunkBytes(data, 4);
  assert.deepEqual(chunks.map((c) => c.length), [4, 4, 2]);
  assert.deepEqual([...chunks.flatMap((c) => [...c])], [...data]);
  assert.throws(() => chunkBytes(data, 0));
});
