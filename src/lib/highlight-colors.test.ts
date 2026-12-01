import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HIGHLIGHT_COLORS, HIGHLIGHT_COLOR_NAMES, highlightColorOf, highlightSlotOf, highlightSlotUsers, nextHighlightPosition, positionForColor, positionInSlot } from './highlight-colors.ts';

const channel = (hex: string, i: number) => {
  const c = parseInt(hex.slice(i, i + 2), 16) / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const luminance = (hex: string) => 0.2126 * channel(hex, 1) + 0.7152 * channel(hex, 3) + 0.0722 * channel(hex, 5);
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
// CIE2000 색 차이(ΔE2000). 색 목록을 바꿀 때 비슷한 색이 들어오는 것을 막는 하한선이다(사람이 느끼는 차이에 가깝다).
const lab = (hex: string): [number, number, number] => {
  const [r, g, b] = [channel(hex, 1), channel(hex, 3), channel(hex, 5)];
  const x = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047;
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883;
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
};
const distance = (hexA: string, hexB: string) => {
  const [L1, a1, b1] = lab(hexA);
  const [L2, a2, b2] = lab(hexB);
  const rad = Math.PI / 180;
  const pow7 = (v: number) => v ** 7;
  const Cb = (Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2;
  const G = 0.5 * (1 - Math.sqrt(pow7(Cb) / (pow7(Cb) + pow7(25))));
  const ap1 = (1 + G) * a1;
  const ap2 = (1 + G) * a2;
  const Cp1 = Math.hypot(ap1, b1);
  const Cp2 = Math.hypot(ap2, b2);
  const hue = (b: number, a: number) => {
    const h = Math.atan2(b, a) / rad;
    return h < 0 ? h + 360 : h;
  };
  const h1 = hue(b1, ap1);
  const h2 = hue(b2, ap2);
  let dh = h2 - h1;
  if (Cp1 * Cp2 === 0) dh = 0;
  else if (dh > 180) dh -= 360;
  else if (dh < -180) dh += 360;
  const dL = L2 - L1;
  const dC = Cp2 - Cp1;
  const dH = 2 * Math.sqrt(Cp1 * Cp2) * Math.sin((dh * rad) / 2);
  const Lb = (L1 + L2) / 2;
  const Cpb = (Cp1 + Cp2) / 2;
  let hb = h1 + h2;
  if (Cp1 * Cp2 !== 0) hb = Math.abs(h1 - h2) > 180 ? (h1 + h2 + (h1 + h2 < 360 ? 360 : -360)) / 2 : (h1 + h2) / 2;
  const T = 1 - 0.17 * Math.cos((hb - 30) * rad) + 0.24 * Math.cos(2 * hb * rad) + 0.32 * Math.cos((3 * hb + 6) * rad) - 0.2 * Math.cos((4 * hb - 63) * rad);
  const dTheta = 30 * Math.exp(-(((hb - 275) / 25) ** 2));
  const Rc = 2 * Math.sqrt(pow7(Cpb) / (pow7(Cpb) + pow7(25)));
  const Sl = 1 + (0.015 * (Lb - 50) ** 2) / Math.sqrt(20 + (Lb - 50) ** 2);
  const Sc = 1 + 0.045 * Cpb;
  const Sh = 1 + 0.015 * Cpb * T;
  const Rt = -Math.sin(2 * dTheta * rad) * Rc;
  return Math.sqrt((dL / Sl) ** 2 + (dC / Sc) ** 2 + (dH / Sh) ** 2 + Rt * (dC / Sc) * (dH / Sh));
};

// 칩 바탕: 최초(slate-50)·추가(emerald-50)·수정(amber-50), 그리고 전량 미출고(amber-100).
const CHIP_BACKGROUNDS = ['#f8fafc', '#ecfdf5', '#fffbeb'];
const UNSHIPPED_BACKGROUND = '#fef3c7';
// ΔE2000 하한(2026-12-02 색 목록의 실제 값: 앞 6색 22.2, 앞 6색 밖의 가장 가까운 쌍 7.2, 12색 전체 6.3).
// 현재 12색의 최소는 18이었지만 어두운 색끼리라 작은 글자에서 구분이 안 됐다 — 숫자만이 아니라 색 이름이 달라야 한다(아래 이름 검사).
const FIRST_SET = 6;
const FLOOR_FIRST = 20;
const FLOOR_ALL = 6;

test('강조색은 서로 충분히 다르다(앞 6색은 더 멀다)', () => {
  for (let i = 0; i < HIGHLIGHT_COLORS.length; i++) {
    for (let j = i + 1; j < HIGHLIGHT_COLORS.length; j++) {
      const d = distance(HIGHLIGHT_COLORS[i], HIGHLIGHT_COLORS[j]);
      const floor = j < FIRST_SET ? FLOOR_FIRST : FLOOR_ALL;
      assert.ok(d >= floor, `${HIGHLIGHT_COLOR_NAMES[i]} ↔ ${HIGHLIGHT_COLOR_NAMES[j]}: ${d.toFixed(1)} < ${floor}`);
    }
  }
});

test('칩 바탕에서 읽힌다(대비 4.5 이상, 전량 미출고 칩은 4.3 이상)', () => {
  for (const c of HIGHLIGHT_COLORS) {
    for (const bg of CHIP_BACKGROUNDS) assert.ok(contrast(c, bg) >= 4.5, `${c} on ${bg}: ${contrast(c, bg).toFixed(2)}`);
    assert.ok(contrast(c, UNSHIPPED_BACKGROUND) >= 4.3, `${c} on ${UNSHIPPED_BACKGROUND}: ${contrast(c, UNSHIPPED_BACKGROUND).toFixed(2)}`);
  }
});

// 어둡고 탁한 색(갈색·올리브·와인 …)이 작은 글자에서 검정으로 보여 구분이 안 됐다(2026-12-02, 칠판 확인). 밝기가 너무 낮거나 색이 흐린 색은 넣지 않는다.
test('검정 글자로 오해될 만큼 어둡거나 흐린 색은 없다', () => {
  for (const [i, c] of HIGHLIGHT_COLORS.entries()) {
    const [L, a, b] = lab(c);
    assert.ok(L >= 40, `${HIGHLIGHT_COLOR_NAMES[i]}: 밝기 ${L.toFixed(0)} < 40`);
    assert.ok(Math.hypot(a, b) >= 28, `${HIGHLIGHT_COLOR_NAMES[i]}: 채도 ${Math.hypot(a, b).toFixed(0)} < 28`);
  }
});

test('색 이름이 서로 다르다', () => assert.equal(new Set(HIGHLIGHT_COLOR_NAMES).size, HIGHLIGHT_COLOR_NAMES.length));


test('nextHighlightPosition: 처음부터 고르면 0, 1, 2 …', () => {
  const used: number[] = [];
  for (let i = 0; i < 8; i++) used.push(nextHighlightPosition(used));
  assert.deepEqual(used, [0, 1, 2, 3, 4, 5, 6, 7]);
});

test('해제해도 남은 상품의 색은 그대로이고, 새 상품은 빈 색을 받는다', () => {
  const remaining = [1, 2]; // 첫 번째(0)를 해제
  assert.deepEqual(remaining.map((p) => highlightColorOf(p)), [HIGHLIGHT_COLORS[1], HIGHLIGHT_COLORS[2]]);
  assert.equal(highlightColorOf(nextHighlightPosition(remaining)), HIGHLIGHT_COLORS[0]);
});

test('색 수를 넘어 겹쳐 쓰는 중에도 빈 색이 있으면 반드시 빈 색을 받는다', () => {
  // 12색을 모두 쓰고 첫 색을 한 번 더 쓰는 상태에서 4번째 색(3)을 해제 → 그 색이 비었으므로 그 색
  const n = HIGHLIGHT_COLORS.length;
  const used = [...Array.from({ length: n }, (_, i) => i).filter((i) => i !== 3), n];
  assert.equal(highlightColorOf(nextHighlightPosition(used)), HIGHLIGHT_COLORS[3]);
});

test('nextHighlightPosition은 이미 쓰는 번호를 다시 주지 않는다', () => {
  for (const used of [[0], [1, 2, 3, 4, 5, 6], [0, 6, 12], [5, 11, 0, 1]]) assert.ok(!used.includes(nextHighlightPosition(used)));
});

test('지난번에 쓴 색이 비어 있으면 그 색을 주고, 다른 상품이 쓰고 있으면 빈 색을 준다', () => {
  assert.equal(highlightSlotOf(nextHighlightPosition([], 3)), 3);
  assert.equal(highlightSlotOf(nextHighlightPosition([0, 1], 3)), 3);
  assert.equal(highlightSlotOf(nextHighlightPosition([3], 3)), 0);
  assert.equal(highlightSlotOf(nextHighlightPosition([0, 1], null)), 2);
});

test('색을 직접 고르면 그 색 자리의 안 쓴 번호를 받고, 같은 색도 허용한다', () => {
  assert.equal(positionInSlot([], 4), 4);
  const n = HIGHLIGHT_COLORS.length;
  const dup = positionInSlot([4, 4 + n], 4);
  assert.equal(highlightSlotOf(dup), 4);
  assert.ok(![4, 4 + n].includes(dup));
});

test('색을 고르면: 꺼진 상품은 켜지고, 같은 색이면 저장할 것이 없다', () => {
  const list = [{ name: '광어', position: 4 }, { name: '우럭', position: 1 }];
  assert.equal(positionForColor(list, '농어', 7), 7);
  assert.equal(highlightSlotOf(positionForColor(list, '농어', 4)!), 4);
  assert.notEqual(positionForColor(list, '농어', 4), 4); // 광어가 쓰는 번호는 다시 주지 않는다
  assert.equal(positionForColor(list, '광어', 4), null);
  assert.equal(positionForColor(list, '광어', 1), 1 + HIGHLIGHT_COLORS.length);
});

test('팔레트의 사용 중 표시는 자기 자신을 빼고 색 자리별로 모은다', () => {
  const list = [{ name: '광어', position: 4 }, { name: '농어', position: 4 + HIGHLIGHT_COLORS.length }, { name: '우럭', position: 1 }];
  assert.deepEqual([...highlightSlotUsers(list, '우럭')], [[4, ['광어', '농어']]]);
  assert.deepEqual([...highlightSlotUsers(list, '광어')], [[4, ['농어']], [1, ['우럭']]]);
});

test('색 이름은 색 목록과 개수가 같다', () => assert.equal(HIGHLIGHT_COLOR_NAMES.length, HIGHLIGHT_COLORS.length));
