import test from 'node:test';
import assert from 'node:assert/strict';
import { estimateEm, fitFontPx, gridLayout } from './weighing/fit-text.ts';

test('estimateEm counts hangul as wider than digits', () => {
  assert.ok(estimateEm('활전갱이') > estimateEm('1234'));
  assert.equal(estimateEm(''), 0);
});

test('fitFontPx shrinks long names to fit and respects the limits', () => {
  assert.equal(fitFontPx('활전갱이', 400, 28, 18), 28); // 넉넉하면 최대
  const long = fitFontPx('통영바다수산물유통센터', 170, 28, 18);
  assert.ok(long < 28 && long >= 18);
  assert.equal(fitFontPx('통영바다수산물유통센터통영바다수산물', 100, 28, 18), 18); // 아무리 좁아도 최소 아래로 안 내려감
});

test('gridLayout gives 6x4 for 24 tiles in the pick area', () => {
  const g = gridLayout(24, 1284, 560, 12, 1.5);
  assert.equal(g.cols * g.rows >= 24, true);
  assert.equal(g.cols, 6);
  assert.equal(g.rows, 4);
});

test('gridLayout handles one and zero cells', () => {
  assert.equal(gridLayout(1, 500, 300, 10, 2).cols, 1);
  assert.equal(gridLayout(0, 500, 300, 10, 2).cols, 1);
});
