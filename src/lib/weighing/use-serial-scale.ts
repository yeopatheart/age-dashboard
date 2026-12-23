'use client';

// 계량대 저울 연결(시리얼 케이블). 브라우저에서만 쓴다.
// 화면(React) 바깥에 하나만 두어서 화면을 오가도 연결이 유지된다. 한 번 고른 저울은 다음 접속부터 고르는 창 없이 저절로 잇는다.
import { useSyncExternalStore } from 'react';
import { EMPTY_SCALE, parseScaleLine, shownOf, spend, stepScale, takeBack, type ScaleState } from './scale-reading';
import { bytesToText, takeLines } from './serial-format';
import { getSerial, type SerialOpenOptions, type SerialPortLike } from './web-serial';

// 저울 설정(F6=0, F7=0, F8=0)과 같아야 한다: docs/decisions/2026-12-23-weighing-real-scale.md
const SCALE_SERIAL: SerialOpenOptions = { baudRate: 2400, dataBits: 7, stopBits: 1, parity: 'even', flowControl: 'none' };
// 저울은 1초에 약 12번 보낸다. 이만큼 아무것도 안 오면 저울이 꺼졌거나 선이 빠진 것으로 본다(USB는 꽂혀 있어도).
const SILENT_MS = 2500;

// idle 연결 안 함 · connecting 여는 중 · silent 열렸는데 저울이 아무것도 안 보냄 · ready 무게가 들어옴
export type SerialScaleStatus = 'unsupported' | 'idle' | 'connecting' | 'silent' | 'ready';

export interface SerialScaleSnapshot {
  status: SerialScaleStatus;
  weightG: number;
  stable: boolean;
  message: string; // 연결하지 못한 까닭. 없으면 빈 문자열
}

export interface ScaleHandlers {
  onSettle: (grams: number) => void;
  onLift: (grams: number) => void;
}

const SERVER_SNAPSHOT: SerialScaleSnapshot = { status: 'idle', weightG: 0, stable: false, message: '' };

class SerialScale {
  private snap: SerialScaleSnapshot = SERVER_SNAPSHOT;
  private listeners = new Set<() => void>();
  private handlers: ScaleHandlers | null = null;
  private state: ScaleState = EMPTY_SCALE;
  private pending = '';
  private lastLineAt = 0;
  private started = false;
  private port: SerialPortLike | null = null;
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  private loop: Promise<void> = Promise.resolve();
  private stopping = false;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  getSnapshot = (): SerialScaleSnapshot => this.snap;

  private set(patch: Partial<SerialScaleSnapshot>) {
    const next = { ...this.snap, ...patch };
    // 1초에 12번 같은 무게가 들어오므로 달라졌을 때만 화면에 알린다.
    if (next.status === this.snap.status && next.weightG === this.snap.weightG && next.stable === this.snap.stable && next.message === this.snap.message) return;
    this.snap = next;
    this.listeners.forEach((l) => l());
  }

  setHandlers(handlers: ScaleHandlers | null) {
    this.handlers = handlers;
  }

  // 계량 화면이 열릴 때 한 번: 전에 고른 저울이 꽂혀 있으면 잇고, 나중에 꽂아도 잇는다.
  start() {
    if (this.started) return;
    this.started = true;
    const serial = getSerial();
    if (!serial) {
      this.set({ status: 'unsupported' });
      return;
    }
    serial.addEventListener('connect', () => void this.openKnown());
    void this.openKnown();
  }

  private async openKnown() {
    if (this.port || this.snap.status === 'connecting') return;
    const [known] = (await getSerial()?.getPorts()) ?? [];
    if (known) await this.open(known);
  }

  // 저울 아이콘을 눌렀을 때: 저울을 고르는 창을 연다.
  async connect(): Promise<void> {
    const serial = getSerial();
    if (!serial || this.snap.status === 'connecting' || this.snap.status === 'ready') return;
    let chosen: SerialPortLike;
    try {
      chosen = await serial.requestPort();
    } catch {
      return; // 고르지 않고 창을 닫았다
    }
    await this.close();
    await this.open(chosen);
  }

  private async open(port: SerialPortLike) {
    if (this.port) return;
    this.port = port;
    this.stopping = false;
    this.set({ status: 'connecting', message: '' });
    try {
      await port.open(SCALE_SERIAL);
    } catch {
      this.port = null;
      this.set({ status: 'idle', message: '저울을 열지 못했어요. 다른 창에서 저울을 쓰고 있으면 닫아 주세요' });
      return;
    }
    this.clear();
    this.lastLineAt = 0;
    this.set({ status: 'silent' });
    this.loop = this.read(port);
  }

  private async close() {
    if (!this.port) return;
    this.stopping = true;
    await this.reader?.cancel().catch(() => undefined);
    await this.loop;
  }

  // 케이블이 뽑힐 때까지 읽는다. 패리티 오류 같은 일시 오류 뒤에는 포트가 살아 있으므로 새 reader로 이어 읽는다.
  private async read(port: SerialPortLike) {
    const watch = setInterval(() => {
      if (this.snap.status === 'ready' && Date.now() - this.lastLineAt > SILENT_MS) {
        this.clear();
        this.set({ status: 'silent' });
      }
    }, 500);
    while (port.readable && !this.stopping) {
      const reader = port.readable.getReader();
      this.reader = reader;
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          if (value) this.receive(value);
        }
      } catch {
        this.pending = ''; // 깨진 조각은 버린다
      } finally {
        reader.releaseLock();
        this.reader = null;
      }
    }
    clearInterval(watch);
    await port.close().catch(() => undefined);
    this.port = null;
    this.clear();
    this.set({ status: 'idle' });
  }

  // 끊기면 재던 무게를 버린다. 내린 것이 아니므로 담지 않는다.
  private clear() {
    this.pending = '';
    this.state = EMPTY_SCALE;
    this.set({ weightG: 0, stable: false });
  }

  private receive(bytes: Uint8Array) {
    const { lines, rest } = takeLines(this.pending, bytesToText(bytes));
    this.pending = rest;
    for (const text of lines) {
      const line = parseScaleLine(text);
      if (!line) continue;
      this.lastLineAt = Date.now();
      const { state, event } = stepScale(this.state, line, this.lastLineAt);
      this.state = state;
      this.set({ status: 'ready', message: '', ...shownOf(state) });
      if (event?.type === 'settle') this.handlers?.onSettle(event.grams);
      if (event?.type === 'lift') this.handlers?.onLift(event.grams);
    }
  }

  // 담은 뒤: 저울에 남은 생선은 내릴 때까지 무시한다.
  spend() {
    this.state = spend(this.state);
    this.set(shownOf(this.state));
  }
  // 되돌린 뒤: 아직 저울에 있으면 그 무게를 다시 보여 준다.
  takeBack() {
    this.state = takeBack(this.state);
    this.set(shownOf(this.state));
  }
}

export const serialScale = new SerialScale();

export const useSerialScale = (): SerialScaleSnapshot => useSyncExternalStore(serialScale.subscribe, serialScale.getSnapshot, () => SERVER_SNAPSHOT);
