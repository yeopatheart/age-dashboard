import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EMPTY_SCALE, parseScaleLine, shownOf, spend, stepScale, takeBack, type ScaleEvent, type ScaleState } from './weighing/scale-reading.ts';

// 80ms마다 한 줄씩(실제 저울은 1초에 약 12줄) 흘려 보내고 일어난 일을 모은다.
function feed(state: ScaleState, lines: Array<[status: 'ST' | 'US', kg: number, count: number]>, start = 0) {
  const events: ScaleEvent[] = [];
  let now = start;
  for (const [status, kg, count] of lines) {
    for (let i = 0; i < count; i += 1) {
      const text = `${status},${kg < 0 ? '-' : '+'}${Math.abs(kg).toFixed(2).padStart(8, '0')} kg`;
      const line = parseScaleLine(text);
      assert.ok(line, text);
      const next = stepScale(state, line, now);
      state = next.state;
      if (next.event) events.push(next.event);
      now += 80;
    }
  }
  return { state, events, now };
}

test('parseScaleLine: 실제로 받은 줄과 설명서의 줄을 g으로 읽는다', () => {
  assert.deepEqual(parseScaleLine('ST,+00000.54 kg'), { stable: true, grams: 540 });
  assert.deepEqual(parseScaleLine('US,+00123.45 kg'), { stable: false, grams: 123450 });
  assert.deepEqual(parseScaleLine('ST,-00000.02 kg'), { stable: true, grams: -20 });
  assert.deepEqual(parseScaleLine('OL,+99999.99 kg'), { stable: false, grams: null });
});

test('parseScaleLine: 깨진 줄·개수 세기·명령 응답은 버린다', () => {
  for (const bad of ['', '*·m···r*"·[g', 'ST,+0000', '00.54 kg', 'QT,+00000012 PC', 'ST,+00000.54 kgST,+00000.54 kg', '?', 'I', 'TOTAL,+0000001 kg']) assert.equal(parseScaleLine(bad), null, bad);
});

test('올려서 안정되면 한 번만 정해지고, 내리면 그 무게로 담는다', () => {
  const r = feed(EMPTY_SCALE, [['ST', 0, 5], ['US', 0.3, 3], ['US', 0.6, 2], ['ST', 0.54, 40], ['US', 0.2, 2], ['ST', 0, 5]]);
  assert.deepEqual(r.events, [{ type: 'settle', grams: 540 }, { type: 'lift', grams: 540 }]);
  assert.deepEqual(shownOf(r.state), { weightG: 0, stable: false });
});

test('0.5초가 안 되면 정해지지 않고, 그대로 내리면 아무 일도 없다', () => {
  assert.deepEqual(feed(EMPTY_SCALE, [['US', 0.3, 3], ['ST', 0.54, 5], ['US', 0.2, 2], ['ST', 0, 5]]).events, []);
});

test('한 눈금(20g) 흔들림은 같은 무게로 본다', () => {
  const r = feed(EMPTY_SCALE, [['ST', 0.54, 20], ['ST', 0.56, 20], ['ST', 0.52, 20], ['ST', 0.54, 20]]);
  assert.deepEqual(r.events, [{ type: 'settle', grams: 540 }]);
  assert.deepEqual(shownOf(r.state), { weightG: 540, stable: true });
});

test('무게가 크게 바뀌면 새 무게로 다시 정해진다', () => {
  assert.deepEqual(feed(EMPTY_SCALE, [['ST', 0.54, 20], ['US', 0.8, 3], ['ST', 1.1, 20]]).events.map((e) => e.grams), [540, 1100]);
});

test('담은 생선은 내릴 때까지 무시하고, 다음 생선은 새로 잰다', () => {
  const first = feed(EMPTY_SCALE, [['ST', 0.54, 20]]);
  const used = spend(first.state);
  assert.deepEqual(shownOf(used), { weightG: 0, stable: false });
  const r = feed(used, [['ST', 0.54, 20], ['ST', 0.9, 20], ['US', 0.2, 2], ['ST', 0, 5], ['ST', 0.62, 20]], first.now);
  assert.deepEqual(r.events, [{ type: 'settle', grams: 620 }]);
});

test('되돌리면 아직 저울에 있는 생선이 다시 보인다', () => {
  const used = spend(feed(EMPTY_SCALE, [['ST', 0.54, 20]]).state);
  assert.deepEqual(shownOf(takeBack(used)), { weightG: 540, stable: true });
});

test('이미 비어 있을 때 담음 표시를 해도 다음 생선을 막지 않는다', () => {
  assert.deepEqual(feed(spend(EMPTY_SCALE), [['ST', 0.54, 20]]).events, [{ type: 'settle', grams: 540 }]);
});

test('그릇을 내려 음수가 되어도 빈 저울로 본다', () => {
  assert.deepEqual(shownOf(feed(EMPTY_SCALE, [['ST', -0.3, 20]]).state), { weightG: 0, stable: false });
});
