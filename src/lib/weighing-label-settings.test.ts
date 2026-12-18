import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_WEIGH_LABEL, normalizeWeighLabel, printDirection, weighLabelLayout, type WeighLabelSettings } from './weighing/label-settings.ts';

const W = 800; // 100mm × 203dpi (8의 배수로 올린 가로 점 수)
const H = 400;
const settings = (patch: Partial<WeighLabelSettings> = {}): WeighLabelSettings => ({ ...DEFAULT_WEIGH_LABEL, ...patch });

test('normalizeWeighLabel falls back to defaults for missing or broken values', () => {
  assert.deepEqual(normalizeWeighLabel(undefined), DEFAULT_WEIGH_LABEL);
  assert.deepEqual(normalizeWeighLabel(null), DEFAULT_WEIGH_LABEL);
  assert.deepEqual(normalizeWeighLabel('not an object'), DEFAULT_WEIGH_LABEL);
  assert.deepEqual(normalizeWeighLabel({ widthMm: 'abc', dpi: 777, align: 'right', weightSize: 'huge', border: 'yes' }), DEFAULT_WEIGH_LABEL);
});

test('normalizeWeighLabel keeps valid values and clamps out-of-range ones', () => {
  const s = normalizeWeighLabel({ widthMm: 80, heightMm: 40, dpi: 300, gapMm: 3, marginMm: 4.5, align: 'center', border: true, weightSize: 'large', flip: true });
  assert.equal(s.widthMm, 80);
  assert.equal(s.heightMm, 40);
  assert.equal(s.dpi, 300);
  assert.equal(s.marginMm, 4.5);
  assert.equal(s.align, 'center');
  assert.equal(s.border, true);
  assert.equal(s.weightSize, 'large');
  assert.equal(s.flip, true);
  const wild = normalizeWeighLabel({ widthMm: 9999, heightMm: -5, gapMm: 99, marginMm: 99 });
  assert.equal(wild.widthMm, 120);
  assert.equal(wild.heightMm, 15);
  assert.equal(wild.gapMm, 10);
  assert.equal(wild.marginMm, 10);
  assert.equal(normalizeWeighLabel({ marginMm: 2.3 }).marginMm, 2.5); // 0.5mm 단위
});

test('normalizeWeighLabel never leaves a label with nothing to show', () => {
  const s = normalizeWeighLabel({ showProduct: false, showWeight: false, showTime: false });
  assert.equal(s.showWeight, true);
  assert.equal(normalizeWeighLabel({ showProduct: false, showWeight: false, showTime: true }).showWeight, false);
});

test('printDirection is 1 by default and 0 when the label comes out upside down', () => {
  assert.equal(printDirection(settings()), 1);
  assert.equal(printDirection(settings({ flip: true })), 0);
});

test('layout puts the three rows top to bottom with equal gaps inside the margin', () => {
  const l = weighLabelLayout(settings(), W, H);
  assert.deepEqual(l.rows.map((r) => r.kind), ['product', 'weight', 'time']);
  assert.equal(l.marginPx, 24); // 3mm @203dpi
  assert.equal(l.innerWidth, W - 48);
  // 기준선이 위에서 아래로 늘어난다
  assert.ok(l.rows[0].baselineY < l.rows[1].baselineY && l.rows[1].baselineY < l.rows[2].baselineY);
  // 글자 윗선(기준선 - 글자 높이 × 0.85)부터 앞 글자 아랫선까지의 간격이 모두 같다(±2점)
  const tops = l.rows.map((r) => r.baselineY - r.fontPx * 0.85);
  const bottoms = l.rows.map((r) => r.baselineY + r.fontPx * 0.15);
  const gaps = [tops[0] - l.marginPx, tops[1] - bottoms[0], tops[2] - bottoms[1], H - l.marginPx - bottoms[2]];
  assert.ok(Math.max(...gaps) - Math.min(...gaps) <= 2, `gaps ${gaps.join(',')}`);
  assert.ok(l.rows.every((r) => r.x === 24 && r.align === 'left'));
});

test('every row stays inside the margins whatever the sizes are', () => {
  for (const size of ['small', 'normal', 'large'] as const) {
    for (const heightMm of [20, 30, 50, 80]) {
      const height = Math.round((heightMm * 203) / 25.4);
      const l = weighLabelLayout(settings({ heightMm, productSize: size, weightSize: size, timeSize: size, marginMm: 5 }), W, height);
      for (const r of l.rows) {
        assert.ok(r.baselineY - r.fontPx * 0.85 >= l.marginPx - 1, `${size} ${heightMm}mm top`);
        assert.ok(r.baselineY + r.fontPx * 0.15 <= height - l.marginPx + 1, `${size} ${heightMm}mm bottom`);
      }
    }
  }
});

test('large text on a short label shrinks together instead of overflowing', () => {
  const height = Math.round((20 * 203) / 25.4);
  const normal = weighLabelLayout(settings({ heightMm: 20 }), W, height);
  const large = weighLabelLayout(settings({ heightMm: 20, productSize: 'large', weightSize: 'large', timeSize: 'large' }), W, height);
  const sum = (rows: { fontPx: number }[]) => rows.reduce((a, r) => a + r.fontPx, 0);
  assert.ok(sum(large.rows) <= (height - large.marginPx * 2) * 0.92 + 3);
  assert.ok(sum(large.rows) >= sum(normal.rows) - 3); // 줄어도 보통보다 눈에 띄게 작아지지는 않는다
});

test('hidden rows are left out and centre align uses the middle', () => {
  const l = weighLabelLayout(settings({ showProduct: false, align: 'center' }), W, H);
  assert.deepEqual(l.rows.map((r) => r.kind), ['weight', 'time']);
  assert.ok(l.rows.every((r) => r.x === W / 2 && r.align === 'center'));
});

test('a border raises the margin to at least 2mm so text does not touch the line', () => {
  const noBorder = weighLabelLayout(settings({ marginMm: 0 }), W, H);
  const border = weighLabelLayout(settings({ marginMm: 0, border: true }), W, H);
  assert.equal(noBorder.marginPx, 0);
  assert.equal(noBorder.borderPx, 0);
  assert.equal(border.marginPx, 16); // 2mm @203dpi
  assert.ok(border.borderPx >= 2);
});

test('weight is the biggest row by default and time the smallest', () => {
  const l = weighLabelLayout(settings(), W, H);
  const by = Object.fromEntries(l.rows.map((r) => [r.kind, r.fontPx]));
  assert.ok(by.weight > by.product && by.product > by.time);
});
