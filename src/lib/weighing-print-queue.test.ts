import test from 'node:test';
import assert from 'node:assert/strict';
import { cancelJob, EMPTY_QUEUE, enqueueJob, finishJob, labelStateOf, SEND_STEPS, slowerStep, type LabelJob } from './weighing/print-queue.ts';

const job = (id: string): LabelJob => ({ id, product: '활전갱이', grams: 1870, measuredAt: 1_700_000_000_000 });

test('labels line up in order and a queued label is not added twice', () => {
  let view = enqueueJob(EMPTY_QUEUE, job('a'));
  view = enqueueJob(view, job('b'));
  view = enqueueJob(view, job('a'));
  assert.deepEqual(view.queue.map((j) => j.id), ['a', 'b']);
  assert.equal(labelStateOf(view, 'a'), 'queued');
  assert.equal(labelStateOf(view, 'zzz'), 'none');
});

test('state follows sending, finishing and failing', () => {
  let view = enqueueJob(EMPTY_QUEUE, job('a'));
  view = { ...view, currentId: 'a' };
  assert.equal(labelStateOf(view, 'a'), 'printing');
  view = finishJob(view, 'a');
  assert.equal(labelStateOf(view, 'a'), 'printed');
  assert.equal(view.queue.length, 0);
  view = { ...enqueueJob(view, job('b')), failedId: 'b' };
  assert.equal(labelStateOf(view, 'b'), 'failed');
});

test('printing again clears the printed mark', () => {
  const printed = finishJob(enqueueJob(EMPTY_QUEUE, job('a')), 'a');
  const again = enqueueJob(printed, job('a'));
  assert.equal(labelStateOf(again, 'a'), 'queued');
  assert.deepEqual(again.printedIds, []);
});

test('cancel: a waiting label leaves quietly, a printed or printing one must be peeled off', () => {
  const waiting = enqueueJob(EMPTY_QUEUE, job('a'));
  const quiet = cancelJob(waiting, 'a');
  assert.equal(quiet.mustPeel, false);
  assert.equal(quiet.view.queue.length, 0);

  const printed = finishJob(waiting, 'a');
  assert.equal(cancelJob(printed, 'a').mustPeel, true);

  const printing = { ...waiting, currentId: 'a' };
  const peel = cancelJob(printing, 'a');
  assert.equal(peel.mustPeel, true);
  assert.equal(peel.view.queue.length, 1); // 보내는 중인 장은 못 멈춘다

  assert.equal(cancelJob(EMPTY_QUEUE, 'x').mustPeel, false);
});

test('send speed starts at the fastest step and ends at the verified one', () => {
  assert.deepEqual(SEND_STEPS[0], { chunkSize: 512, delayMs: 0 });
  assert.deepEqual(SEND_STEPS.at(-1), { chunkSize: 100, delayMs: 10 });
  assert.equal(slowerStep(0), 1);
  assert.equal(slowerStep(SEND_STEPS.length - 1), SEND_STEPS.length - 1);
});
