// 브라우저 시리얼(Web Serial)로 RS-232C 저울(지시계)을 읽는 도우미. 브라우저에서만 쓴다.
// TypeScript 기본 타입에 Web Serial이 없어서 필요한 부분만 여기서 정의한다(라이브러리를 더하지 않는다).
// 지원: 맥·윈도우의 크롬·엣지. 아이폰·아이패드의 사파리·Bluefy는 지원하지 않는다.

export type SerialParity = 'none' | 'even' | 'odd';

export interface SerialOpenOptions {
  baudRate: number;
  dataBits: 7 | 8;
  stopBits: 1 | 2;
  parity: SerialParity;
  flowControl: 'none';
}

export interface SerialPortInfo {
  usbVendorId?: number;
  usbProductId?: number;
}

export interface SerialPortLike {
  // 포트가 열려 있고 치명적 오류가 없을 때만 값이 있다. 오류 뒤에도 값이 남아 있으면 새 reader로 이어 읽을 수 있다.
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
  open(options: SerialOpenOptions): Promise<void>;
  close(): Promise<void>;
  getInfo(): SerialPortInfo;
}

interface SerialApi {
  requestPort(): Promise<SerialPortLike>;
  getPorts(): Promise<SerialPortLike[]>; // 전에 허락한 기기 가운데 지금 꽂혀 있는 것
  addEventListener(type: 'connect', listener: () => void): void; // 허락한 기기를 꽂았을 때
}

/** 이 브라우저에 Web Serial이 있으면 그 입구를, 없으면 null. */
export function getSerial(): SerialApi | null {
  if (typeof navigator === 'undefined' || !('serial' in navigator)) return null;
  return (navigator as Navigator & { serial: SerialApi }).serial;
}

export const BAUD_RATES = [1200, 2400, 4800, 9600, 19200];
export const DATA_BITS: Array<7 | 8> = [7, 8];
export const PARITIES: Array<{ value: SerialParity; label: string }> = [
  { value: 'even', label: '짝수 (even)' },
  { value: 'odd', label: '홀수 (odd)' },
  { value: 'none', label: '없음 (none)' },
];
