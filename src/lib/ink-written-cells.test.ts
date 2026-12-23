import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writtenCells, type WeightCell } from './ink/written-cells.ts';

// 칠판 크기의 칸 둘(폭 128, 높이 17). 숫자는 오른쪽 끝에 붙는다.
const cell = (id: string, left: number): WeightCell => ({ id, chip: { left, top: 100, width: 128, height: 17 }, label: { left: left + 95, top: 100, width: 31, height: 17 } });
const cells = [cell('a', 0), cell('b', 130)];
const digit = (x: number, y = 101) => [{ x, y }, { x: x + 6, y: y + 3 }, { x: x + 1, y: y + 8 }, { x: x + 6, y: y + 14 }];
const ids = (...strokes: { x: number; y: number }[][]) => [...writtenCells(strokes, cells)];

test('칸 오른쪽에 쓴 숫자가 있으면 그 칸이다', () => {
  assert.deepEqual(ids(digit(80), digit(90), digit(100)), ['a']);
  assert.deepEqual(ids([{ x: 100, y: 101 }, { x: 101, y: 115 }]), ['a']); // 숫자 1처럼 세로로 곧은 획도 글씨다
});

test('줄을 그은 선과 작은 점은 글씨가 아니다', () => {
  assert.deepEqual(ids([{ x: 4, y: 110 }, { x: 60, y: 107 }, { x: 120, y: 109 }]), []);
  assert.deepEqual(ids([{ x: 4, y: 116 }, { x: 60, y: 109 }, { x: 118, y: 102 }]), []); // 비스듬한 선
  assert.deepEqual(ids([{ x: 100, y: 108 }, { x: 102, y: 109 }]), []);
});

test('앞 칸의 글씨가 옆 칸 왼쪽 끝으로 넘어와도 옆 칸의 숫자는 그대로 둔다', () => {
  assert.deepEqual(ids(digit(118), digit(134)), ['a']);
});

test('다른 줄의 글씨와 관계없고, 이어 쓴 긴 글씨도 알아본다', () => {
  assert.deepEqual(ids(digit(100, 140)), []);
  const joined = Array.from({ length: 12 }, (_, i) => ({ x: 170 + i * 6, y: i % 2 ? 115 : 102 })); // 옆으로 길지만 곧지 않다
  assert.deepEqual(ids(joined), ['b']);
});
