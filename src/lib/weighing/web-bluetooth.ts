// 브라우저 블루투스(Web Bluetooth)로 BLE 라벨 프린터에 명령을 보내는 도우미. 브라우저에서만 쓴다.
// TypeScript 기본 타입에 Web Bluetooth가 없어서 필요한 부분만 여기서 정의한다(라이브러리를 더하지 않는다).
// 지원: 안드로이드 크롬·삼성 인터넷, 아이폰의 Bluefy 앱. 아이폰 사파리·크롬은 지원하지 않는다.

export interface BtCharacteristicProperties {
  read: boolean;
  write: boolean;
  writeWithoutResponse: boolean;
  notify: boolean;
  indicate: boolean;
}

export interface BtCharacteristic {
  uuid: string;
  properties: BtCharacteristicProperties;
  writeValue(value: BufferSource): Promise<void>;
  // 최신 규격의 이름. 없는 브라우저는 writeValue로 대신한다.
  writeValueWithResponse?(value: BufferSource): Promise<void>;
  writeValueWithoutResponse?(value: BufferSource): Promise<void>;
}

export interface BtService {
  uuid: string;
  getCharacteristics(): Promise<BtCharacteristic[]>;
}

export interface BtServer {
  connected: boolean;
  connect(): Promise<BtServer>;
  disconnect(): void;
  getPrimaryServices(): Promise<BtService[]>;
}

export interface BtDevice {
  id: string;
  name?: string;
  gatt?: BtServer;
  addEventListener(type: 'gattserverdisconnected', listener: () => void): void;
  removeEventListener(type: 'gattserverdisconnected', listener: () => void): void;
}

interface BtApi {
  requestDevice(options: { acceptAllDevices: true; optionalServices: string[] }): Promise<BtDevice>;
}

export function getBluetooth(): BtApi | null {
  if (typeof navigator === 'undefined') return null;
  return (navigator as Navigator & { bluetooth?: BtApi }).bluetooth ?? null;
}

// 중국산 BLE 감열·라벨 프린터가 흔히 쓰는 서비스 번호. 브라우저는 미리 적어 둔 서비스만 열어 주므로
// 모르는 번호는 시험 페이지에서 직접 더할 수 있게 한다.
export const KNOWN_PRINTER_SERVICES: string[] = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
  '0000ffe0-0000-1000-8000-00805f9b34fb',
  '0000ff00-0000-1000-8000-00805f9b34fb',
  '0000fff0-0000-1000-8000-00805f9b34fb',
  '0000fee7-0000-1000-8000-00805f9b34fb',
  '0000ae30-0000-1000-8000-00805f9b34fb',
  '00001800-0000-1000-8000-00805f9b34fb',
  '0000180a-0000-1000-8000-00805f9b34fb',
];

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** 입력창에서 쉼표·줄바꿈으로 구분한 서비스 번호 중 올바른 형식만 소문자로 돌려준다(16비트 약식 ffe0도 허용). */
export function parseServiceUuids(input: string): { valid: string[]; invalid: string[] } {
  const valid: string[] = [];
  const invalid: string[] = [];
  for (const raw of input.split(/[\s,]+/).filter(Boolean)) {
    const s = raw.toLowerCase();
    const full = /^[0-9a-f]{4}$/.test(s) ? `0000${s}-0000-1000-8000-00805f9b34fb` : s;
    (UUID_RE.test(full) ? valid : invalid).push(full);
  }
  return { valid, invalid };
}

export interface FoundCharacteristic {
  serviceUuid: string;
  characteristic: BtCharacteristic;
  /** 사람이 읽는 속성 요약, 예: "쓰기·응답없는쓰기". */
  summary: string;
  canWrite: boolean;
}

function summarize(p: BtCharacteristicProperties): string {
  const out: string[] = [];
  if (p.write) out.push('쓰기');
  if (p.writeWithoutResponse) out.push('응답없는쓰기');
  if (p.read) out.push('읽기');
  if (p.notify) out.push('알림');
  if (p.indicate) out.push('표시');
  return out.join('·') || '없음';
}

/** 연결된 프린터가 열어 준 서비스와 특성을 모두 모은다. */
export async function listCharacteristics(server: BtServer): Promise<FoundCharacteristic[]> {
  const found: FoundCharacteristic[] = [];
  for (const service of await server.getPrimaryServices()) {
    for (const characteristic of await service.getCharacteristics()) {
      const p = characteristic.properties;
      found.push({
        serviceUuid: service.uuid,
        characteristic,
        summary: summarize(p),
        canWrite: p.write || p.writeWithoutResponse,
      });
    }
  }
  return found;
}

/** 명령을 쓸 특성 고르기: 응답 없는 쓰기를 우선(빠르다), 그다음 쓰기. */
export function pickWritable(found: FoundCharacteristic[]): FoundCharacteristic | undefined {
  return (
    found.find((f) => f.characteristic.properties.writeWithoutResponse) ??
    found.find((f) => f.characteristic.properties.write)
  );
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** 조각으로 나눠 차례로 보낸다. 앞 조각이 끝나야 다음을 보낸다(프린터 버퍼가 넘치지 않게 간격도 줄 수 있다). */
export async function writeInChunks(
  characteristic: BtCharacteristic,
  data: Uint8Array,
  opts: { chunkSize: number; delayMs: number; onProgress?: (sent: number, total: number) => void },
): Promise<void> {
  const withoutResponse = characteristic.properties.writeWithoutResponse;
  for (let at = 0; at < data.length; at += opts.chunkSize) {
    const chunk = data.slice(at, at + opts.chunkSize);
    if (withoutResponse) {
      await (characteristic.writeValueWithoutResponse ?? characteristic.writeValue).call(characteristic, chunk);
    } else {
      await (characteristic.writeValueWithResponse ?? characteristic.writeValue).call(characteristic, chunk);
    }
    opts.onProgress?.(Math.min(at + chunk.length, data.length), data.length);
    if (opts.delayMs > 0) await sleep(opts.delayMs);
  }
}
