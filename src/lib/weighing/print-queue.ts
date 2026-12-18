// 라벨 출력 대기열의 순수 규칙: 줄 세우기, 취소, 한 장의 상태, 전송 속도 단계.
// 블루투스·화면 없이 돌아가는 순수 함수만 둔다(테스트: src/lib/weighing-print-queue.test.ts).

// 라벨 한 장을 그리는 데 필요한 값. id는 weighings 기록의 id와 같다(출력 표시를 그 기록에 남긴다).
export interface LabelJob {
  id: string;
  product: string;
  grams: number;
  measuredAt: number; // 잰 시각(ms). 다시 뽑아도 같은 시각이 찍힌다
}

// 한 장의 상태: none 대기열에 없음 · queued 줄 서 있음 · printing 보내는 중 · printed 프린터로 나감 · failed 보내지 못함
export type LabelState = 'none' | 'queued' | 'printing' | 'printed' | 'failed';

export interface QueueView {
  queue: LabelJob[];
  currentId: string | null;
  printedIds: string[];
  failedId: string | null;
}

export const EMPTY_QUEUE: QueueView = { queue: [], currentId: null, printedIds: [], failedId: null };

// 줄 맨 뒤에 세운다. 이미 줄 서 있는 장은 다시 세우지 않는다. 다시 뽑는 경우라면 "나간 것" 표시는 지운다.
export function enqueueJob(view: QueueView, job: LabelJob): QueueView {
  if (view.queue.some((j) => j.id === job.id)) return view;
  return {
    ...view,
    queue: [...view.queue, job],
    printedIds: view.printedIds.filter((id) => id !== job.id),
    failedId: view.failedId === job.id ? null : view.failedId,
  };
}

export function labelStateOf(view: QueueView, id: string): LabelState {
  if (view.currentId === id) return 'printing';
  if (view.failedId === id) return 'failed';
  if (view.queue.some((j) => j.id === id)) return 'queued';
  if (view.printedIds.includes(id)) return 'printed';
  return 'none';
}

// 되돌리기 때 대기열에서 뺀다. 아직 줄 서 있기만 했으면 조용히 빠지고, 이미 보냈거나 보내는 중이면 붙인 라벨을 떼라고 알려야 한다.
export function cancelJob(view: QueueView, id: string): { view: QueueView; mustPeel: boolean } {
  const state = labelStateOf(view, id);
  const next: QueueView = {
    ...view,
    queue: view.queue.filter((j) => j.id !== id || view.currentId === id), // 보내는 중인 장은 못 멈춘다
    printedIds: view.printedIds.filter((x) => x !== id),
    failedId: view.failedId === id ? null : view.failedId,
  };
  return { view: next, mustPeel: state === 'printing' || state === 'printed' };
}

// 한 장을 다 보냈을 때: 줄 맨 앞에서 빼고 "나감"으로 적는다.
export function finishJob(view: QueueView, id: string): QueueView {
  return {
    queue: view.queue.filter((j) => j.id !== id),
    currentId: view.currentId === id ? null : view.currentId,
    printedIds: view.printedIds.includes(id) ? view.printedIds : [...view.printedIds, id],
    failedId: view.failedId === id ? null : view.failedId,
  };
}

// 블루투스로 나눠 보내는 속도 단계. 가장 빠른 조합(512바이트·간격 없음)으로 시작하고, 첫 조각부터 거절되면 한 단계씩 느리게 내려간다.
// 마지막 단계(100바이트·10ms)는 실기(XP-D4604B, 아이폰 Bluefy)에서 라벨이 정상으로 나온 것을 확인한 값이다.
export interface SendStep {
  chunkSize: number;
  delayMs: number;
}
export const SEND_STEPS: SendStep[] = [
  { chunkSize: 512, delayMs: 0 },
  { chunkSize: 180, delayMs: 10 },
  { chunkSize: 100, delayMs: 10 },
];
export const slowerStep = (index: number): number => Math.min(index + 1, SEND_STEPS.length - 1);
