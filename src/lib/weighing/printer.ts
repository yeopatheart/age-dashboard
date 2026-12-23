// 계량대 패드의 라벨 프린터 연결과 출력 대기열. 브라우저에서만 쓴다(블루투스·캔버스).
// 화면(React) 바깥에서 연결을 들고 있어서, 화면이 바뀌어도 프린터 연결과 대기열이 유지된다. 화면은 getSnapshot()으로 상태만 읽는다.
// 순서: 저장이 먼저, 출력이 나중이다(저장하는 쪽이 저장에 성공한 뒤에 enqueue를 부른다). 프린터가 꺼져도 계량·저장은 막히지 않고 라벨만 대기한다.
import { drawFishLabel, loadLabelFont } from './label-canvas';
import { printDirection, type WeighLabelSettings } from './label-settings';
import { cancelJob, EMPTY_QUEUE, enqueueJob, finishJob, SEND_STEPS, slowerStep, type LabelJob, type QueueView } from './print-queue';
import { buildTsplImageJob, packBitmap } from './tspl';
import { getBluetooth, KNOWN_PRINTER_SERVICES, listCharacteristics, pickWritable, writeInChunks, type BtCharacteristic, type BtDevice } from './web-bluetooth';

// idle 아직 연결 안 함 · connecting 연결 중 · ready 연결됨 · lost 끊김(자동으로 다시 이어 보고, 안 되면 사람이 누른다) · unsupported 이 브라우저는 못 씀
export type PrinterStatus = 'unsupported' | 'idle' | 'connecting' | 'ready' | 'lost';

export interface PrinterSnapshot extends QueueView {
  status: PrinterStatus;
  deviceName: string | null;
  message: string; // 사람이 읽을 마지막 안내(오류 등). 없으면 빈 문자열
}

export const SERVER_SNAPSHOT: PrinterSnapshot = { ...EMPTY_QUEUE, status: 'unsupported', deviceName: null, message: '' };

const errText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export class PrinterController {
  private snap: PrinterSnapshot;
  private listeners = new Set<() => void>();
  private device: BtDevice | null = null;
  private target: BtCharacteristic | null = null;
  private settings: WeighLabelSettings | null = null;
  private onPrinted: ((id: string) => void) | null = null;
  private stepIndex = 0;
  private pumping = false;
  private watching = new WeakSet<BtDevice>();
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    this.snap = { ...EMPTY_QUEUE, status: getBluetooth() ? 'idle' : 'unsupported', deviceName: null, message: '' };
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  getSnapshot = (): PrinterSnapshot => this.snap;

  private set(patch: Partial<PrinterSnapshot>) {
    this.snap = { ...this.snap, ...patch };
    this.listeners.forEach((l) => l());
  }

  setSettings(settings: WeighLabelSettings) {
    this.settings = settings;
  }
  // 라벨 한 장이 프린터로 나갔을 때 불리는 쪽(기록에 "나감"을 남긴다).
  setOnPrinted(fn: ((id: string) => void) | null) {
    this.onPrinted = fn;
  }

  enqueue(job: LabelJob) {
    this.set(enqueueJob(this.snap, job));
    void this.pump();
  }

  // 되돌리기 때 대기열에서 뺀다. 이미 나갔거나 나가는 중이면 true(붙인 라벨을 떼라고 알린다).
  cancel(id: string): boolean {
    const { view, mustPeel } = cancelJob(this.snap, id);
    this.set(view);
    return mustPeel;
  }

  // 눌러서 연결한다: 한 번 고른 프린터가 있으면 고르는 창 없이 다시 잇고, 없으면 고르는 창을 연다.
  async connect(): Promise<void> {
    if (this.snap.status === 'connecting') return;
    const bt = getBluetooth();
    if (!bt) {
      this.set({ status: 'unsupported', message: '이 브라우저는 프린터 연결을 지원하지 않아요' });
      return;
    }
    const before = this.snap.status;
    this.set({ status: 'connecting', message: '' });
    try {
      if (!this.device) {
        const dev = await bt.requestDevice({ acceptAllDevices: true, optionalServices: KNOWN_PRINTER_SERVICES });
        this.device = dev;
      }
      await this.attach(this.device);
    } catch (e) {
      // 고르는 창을 닫은 경우는 오류로 보지 않는다.
      const cancelled = e instanceof Error && e.name === 'NotFoundError';
      const next: PrinterStatus = cancelled ? before : this.device ? 'lost' : 'idle';
      this.set({ status: next, message: cancelled ? '' : `프린터에 연결하지 못했어요: ${errText(e)}` });
    }
  }

  private async attach(dev: BtDevice): Promise<void> {
    if (!dev.gatt) throw new Error('이 기기는 블루투스 연결을 쓸 수 없어요');
    if (!this.watching.has(dev)) {
      this.watching.add(dev);
      dev.addEventListener('gattserverdisconnected', () => this.onLost());
    }
    const server = await dev.gatt.connect();
    const best = pickWritable(await listCharacteristics(server));
    if (!best) throw new Error('쓸 수 있는 통로를 찾지 못했어요');
    this.target = best.characteristic;
    this.set({ status: 'ready', deviceName: dev.name ?? null, failedId: null, message: '' }); // 다시 이었으면 보내지 못했던 장도 처음부터 다시 보낸다
    void this.pump();
  }

  private onLost() {
    this.target = null;
    this.set({ status: 'lost', currentId: null, message: '프린터 연결이 끊겼어요' });
    // 한 번만 조용히 다시 이어 본다(프린터 전원을 껐다 켠 경우). 안 되면 사람이 연결 버튼을 누른다.
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.snap.status === 'lost' && this.device) void this.connect();
    }, 2000);
  }

  // 라벨 한 장의 그림을 만들어 프린터 명령으로 바꾼다.
  private async render(job: LabelJob): Promise<Uint8Array> {
    const settings = this.settings;
    if (!settings) throw new Error('라벨 설정을 읽지 못했어요');
    await loadLabelFont(`${job.product}0123456789,/: g`);
    const canvas = document.createElement('canvas');
    const { width, height, frameDots } = drawFishLabel(canvas, settings, { product: job.product, weightG: job.grams, measuredAt: new Date(job.measuredAt) });
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('캔버스를 쓸 수 없어요');
    const bitmap = packBitmap(ctx.getImageData(0, 0, width, height).data, width, height, { invert: settings.invert });
    return buildTsplImageJob(settings, bitmap, { direction: printDirection(settings), frameDots });
  }

  // 줄 앞에서부터 한 장씩 보낸다. 연결이 안 돼 있으면 아무것도 하지 않고(대기), 연결되면 다시 시작한다.
  private async pump(): Promise<void> {
    if (this.pumping) return;
    this.pumping = true;
    try {
      while (this.snap.status === 'ready' && this.target && this.snap.queue.length > 0 && this.snap.failedId === null) {
        const job = this.snap.queue[0];
        this.set({ currentId: job.id });
        let sent = 0;
        try {
          const bytes = await this.render(job);
          const step = SEND_STEPS[this.stepIndex];
          await writeInChunks(this.target, bytes, { ...step, onProgress: (n) => (sent = n) });
        } catch (e) {
          if (!this.device?.gatt?.connected) {
            this.set({ currentId: null }); // 끊긴 것: onLost가 상태를 정리한다. 이 장은 줄에 남는다
            break;
          }
          if (sent === 0 && this.stepIndex < SEND_STEPS.length - 1) {
            this.stepIndex = slowerStep(this.stepIndex); // 첫 조각부터 거절되면 더 느린 단계로 같은 장을 다시 보낸다
            this.set({ currentId: null });
            continue;
          }
          // 보내다 말았으면 프린터가 나머지를 기다리고 있을 수 있어 연결을 끊어 정리한다. 이 장은 줄에 남고 다시 연결하면 처음부터 다시 보낸다.
          this.set({ currentId: null, failedId: job.id, message: `라벨을 보내지 못했어요: ${errText(e)}` });
          if (sent > 0) this.device?.gatt?.disconnect();
          break;
        }
        this.set(finishJob(this.snap, job.id));
        this.onPrinted?.(job.id);
      }
    } finally {
      this.pumping = false;
    }
  }

  // 보내지 못한 장을 다시 보낸다.
  retry() {
    if (this.snap.failedId === null) return;
    this.set({ failedId: null, message: '' });
    void this.pump();
  }
}
