'use client';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  buildTsplImageJob,
  buildTsplTextJob,
  encodeRawCommand,
  packBitmap,
  type LabelSpec,
} from '@/lib/weighing/tspl';
import {
  KNOWN_PRINTER_SERVICES,
  getBluetooth,
  listCharacteristics,
  parseServiceUuids,
  pickWritable,
  writeInChunks,
  type BtDevice,
  type FoundCharacteristic,
} from '@/lib/weighing/web-bluetooth';
import { drawFishLabel, formatMeasuredAt, loadLabelFont } from '@/lib/weighing/label-canvas';
import { printDirection, type WeighLabelSettings } from '@/lib/weighing/label-settings';
import { ScaleTest } from './scale-test';

// 프린터 시험 페이지: 블루투스 프린터(XP-D4604B)에 웹에서 직접 출력되는지 확인한다.
// 결과(기록)를 복사해서 개발자에게 보내면, 어떤 통로·명령으로 출력할지 확정한다.

const SAMPLE = { product: '활전갱이', weightG: 1872 };
const SAMPLE_TEXT = '활전갱이 1,872g 측정';

const subscribeNothing = () => () => {};
const shortUuid = (u: string) => (u.endsWith('-0000-1000-8000-00805f9b34fb') ? u.slice(4, 8) : `${u.slice(0, 8)}…`);
const errText = (e: unknown) => {
  if (e instanceof Error) {
    if (e.name === 'NotFoundError') return '프린터를 고르지 않았거나 찾지 못했어요 (NotFoundError)';
    return `${e.name}: ${e.message}`;
  }
  return String(e);
};

const btn = 'min-h-14 rounded-xl px-5 text-lg font-bold disabled:opacity-40';
const primary = `${btn} bg-[#003057] text-white`;
const outline = `${btn} border-2 border-[#003057] bg-white text-[#003057]`;
const field = 'min-h-12 w-full rounded-lg border border-slate-300 bg-white px-3 text-base';
const card = 'rounded-2xl border border-slate-200 bg-white p-5 shadow-sm';

export function DeviceTestClient({ label }: { label: WeighLabelSettings }) {
  // 서버에서는 알 수 없어서 null, 브라우저에서 확인한다(화면이 어긋나지 않게 useSyncExternalStore).
  const supported = useSyncExternalStore(subscribeNothing, () => getBluetooth() !== null, () => null);

  const [device, setDevice] = useState<BtDevice | null>(null);
  const [connected, setConnected] = useState(false);
  const [found, setFound] = useState<FoundCharacteristic[]>([]);
  const [pick, setPick] = useState(0);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [extraUuids, setExtraUuids] = useState('');
  const [spec, setSpec] = useState<LabelSpec>({ widthMm: label.widthMm, heightMm: label.heightMm, dpi: label.dpi, gapMm: label.gapMm });
  const [invert, setInvert] = useState(label.invert);
  const [direction, setDirection] = useState<0 | 1>(printDirection(label));
  const [chunkSize, setChunkSize] = useState(100);
  const [delayMs, setDelayMs] = useState(10);
  const [raw, setRaw] = useState('');
  const [logLines, setLogLines] = useState<string[]>([]);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const specOk = spec.widthMm >= 10 && spec.widthMm <= 120 && spec.heightMm >= 10 && spec.heightMm <= 300 && spec.dpi >= 100 && spec.dpi <= 600 && spec.gapMm >= 0 && spec.gapMm <= 20;
  const target = found[pick];
  const canPrint = connected && !!target?.canWrite && specOk && !busy;

  const log = (message: string) => {
    const time = new Date().toLocaleTimeString('ko-KR', { hour12: false });
    setLogLines((lines) => [...lines, `${time} ${message}`].slice(-300));
  };

  // 라벨 미리보기: 설정이 바뀔 때마다 다시 그린다.
  useEffect(() => {
    if (!specOk) return;
    let cancelled = false;
    void (async () => {
      await loadLabelFont(SAMPLE_TEXT);
      if (cancelled || !canvasRef.current) return;
      drawFishLabel(canvasRef.current, { ...label, ...spec }, { ...SAMPLE, measuredAt: new Date() });
    })();
    return () => {
      cancelled = true;
    };
  }, [label, spec, specOk]);

  const attach = async (dev: BtDevice) => {
    if (!dev.gatt) throw new Error('이 기기는 블루투스 연결(GATT)을 쓸 수 없어요');
    const server = await dev.gatt.connect();
    setConnected(true);
    log('연결됐어요');
    const list = await listCharacteristics(server);
    setFound(list);
    const best = pickWritable(list);
    setPick(best ? list.indexOf(best) : 0);
    if (list.length === 0) {
      log('열린 서비스가 없어요. 아래 "서비스 번호 더하기"에 프린터의 서비스 번호를 적고 다시 찾아 주세요.');
      return;
    }
    log(`통로 ${list.length}개 중 쓸 수 있는 것 ${list.filter((f) => f.canWrite).length}개`);
    list.forEach((f) => log(`· 서비스 ${f.serviceUuid} / 특성 ${f.characteristic.uuid} [${f.summary}]`));
  };

  const connect = async () => {
    const bt = getBluetooth();
    if (!bt) return;
    const { valid, invalid } = parseServiceUuids(extraUuids);
    if (invalid.length) {
      log(`서비스 번호 형식이 틀려요: ${invalid.join(', ')}`);
      return;
    }
    setBusy(true);
    try {
      log('프린터를 고르는 창을 엽니다');
      const dev = await bt.requestDevice({ acceptAllDevices: true, optionalServices: [...KNOWN_PRINTER_SERVICES, ...valid] });
      log(`고른 프린터: ${dev.name ?? '(이름 없음)'}`);
      dev.addEventListener('gattserverdisconnected', () => {
        setConnected(false);
        log('연결이 끊겼어요');
      });
      setDevice(dev);
      await attach(dev);
    } catch (e) {
      log(errText(e));
    } finally {
      setBusy(false);
    }
  };

  // 고르는 창 없이 다시 연결되는지가 계량 화면 설계에 중요한 시험 항목이다.
  const reconnect = async () => {
    if (!device) return;
    setBusy(true);
    try {
      log('같은 프린터에 다시 연결합니다(고르는 창 없이)');
      await attach(device);
    } catch (e) {
      log(`다시 연결 실패: ${errText(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const send = async (name: string, bytes: Uint8Array) => {
    if (!target?.canWrite) {
      log('쓸 수 있는 통로가 없어요');
      return;
    }
    setBusy(true);
    const startedAt = performance.now();
    try {
      log(`${name} 보내기 시작 (${bytes.length}바이트, 조각 ${chunkSize}바이트, 간격 ${delayMs}ms, 통로 ${shortUuid(target.characteristic.uuid)})`);
      await writeInChunks(target.characteristic, bytes, {
        chunkSize,
        delayMs,
        onProgress: (sent, total) => setProgress(Math.round((sent / total) * 100)),
      });
      log(`${name} 전송 끝: ${((performance.now() - startedAt) / 1000).toFixed(1)}초. 프린터에서 라벨이 나오는지 확인하세요`);
    } catch (e) {
      log(`${name} 실패: ${errText(e)}`);
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const printText = () =>
    send('글자 시험 라벨', buildTsplTextJob(spec, ['TEST LABEL', `${spec.widthMm}x${spec.heightMm}mm ${spec.dpi}dpi`, formatMeasuredAt(new Date())], { direction }));

  const printImage = async () => {
    await loadLabelFont(SAMPLE_TEXT);
    const canvas = document.createElement('canvas');
    const { width, height, frameDots } = drawFishLabel(canvas, { ...label, ...spec }, { ...SAMPLE, measuredAt: new Date() });
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const bitmap = packBitmap(ctx.getImageData(0, 0, width, height).data, width, height, { invert });
    await send(`그림 시험 라벨(${width}×${height}점${invert ? ', 반전' : ''})`, buildTsplImageJob(spec, bitmap, { direction, frameDots }));
  };

  const copyLog = async () => {
    try {
      await navigator.clipboard.writeText(logLines.join('\n'));
      log('기록을 복사했어요');
    } catch (e) {
      log(`복사 실패: ${errText(e)}`);
    }
  };

  const numField = (key: keyof LabelSpec, label: string, unit: string) => (
    <label className="flex flex-col gap-1 text-base font-semibold">
      {label}
      <span className="flex items-center gap-2">
        <input
          className={field}
          inputMode="decimal"
          value={spec[key] || ''}
          onChange={(e) => setSpec({ ...spec, [key]: Number(e.target.value) || 0 })}
        />
        <span className="text-slate-500">{unit}</span>
      </span>
    </label>
  );

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-4 p-4 pb-16 text-base text-slate-900">
      <header>
        <h1 className="text-2xl font-extrabold">프린터·저울 시험</h1>
        <p className="mt-1 text-slate-600">
          블루투스 라벨 프린터에 이 페이지에서 직접 출력되는지 확인해요. 순서대로 눌러 보고, 맨 아래 &quot;기록 복사&quot;를 눌러 결과를 보내 주세요.
        </p>
      </header>

      {supported === false && (
        <div className="rounded-xl border-2 border-red-300 bg-red-50 p-4 font-semibold text-red-800">
          이 브라우저는 블루투스 프린터 연결을 지원하지 않아요. 아이폰은 사파리·크롬이 아니라 <b>Bluefy</b> 앱에서, 안드로이드는 <b>크롬</b>에서 이 주소를 열어 주세요.
        </div>
      )}

      <section className={card}>
        <h2 className="mb-3 text-xl font-bold">1. 프린터 연결</h2>
        <p className="mb-3 text-slate-600">프린터 전원을 켜고, 다른 앱(라벨마스터)은 프린터 연결을 끊은 뒤 눌러 주세요.</p>
        <div className="flex flex-wrap gap-3">
          <button className={primary} disabled={supported !== true || busy} onClick={connect}>
            프린터 찾기
          </button>
          <button className={outline} disabled={!device || connected || busy} onClick={reconnect}>
            같은 프린터에 다시 연결
          </button>
        </div>
        <p className="mt-3 font-semibold">
          상태:{' '}
          <span className={connected ? 'text-green-700' : 'text-slate-500'}>
            {connected ? `연결됨 · ${device?.name ?? '이름 없음'}` : device ? `끊김 · ${device.name ?? '이름 없음'}` : '연결 안 됨'}
          </span>
        </p>
        {found.length > 0 && (
          <label className="mt-3 flex flex-col gap-1 font-semibold">
            명령을 보낼 통로
            <select className={field} value={pick} onChange={(e) => setPick(Number(e.target.value))}>
              {found.map((f, i) => (
                <option key={`${f.serviceUuid}/${f.characteristic.uuid}`} value={i}>
                  서비스 {shortUuid(f.serviceUuid)} · 특성 {shortUuid(f.characteristic.uuid)} · {f.summary}
                </option>
              ))}
            </select>
          </label>
        )}
        <details className="mt-3">
          <summary className="cursor-pointer font-semibold text-slate-700">서비스 번호 더하기 (통로가 하나도 안 보일 때)</summary>
          <textarea
            className={`${field} mt-2 font-mono`}
            rows={2}
            placeholder="예: ffe0 또는 49535343-fe7d-4ae5-8fa9-9fafd205e455 (쉼표·줄바꿈으로 구분)"
            value={extraUuids}
            onChange={(e) => setExtraUuids(e.target.value)}
          />
        </details>
      </section>

      <section className={card}>
        <h2 className="mb-3 text-xl font-bold">2. 라벨 설정과 미리보기</h2>
        <div className="grid grid-cols-2 gap-3">
          {numField('widthMm', '가로', 'mm')}
          {numField('heightMm', '세로', 'mm')}
          {numField('dpi', '해상도', 'dpi')}
          {numField('gapMm', '라벨 간격', 'mm')}
        </div>
        {!specOk && <p className="mt-2 font-semibold text-red-700">크기 값이 범위를 벗어났어요.</p>}
        <div className="mt-3 flex flex-col gap-2">
          <label className="flex items-center gap-3 text-base font-semibold">
            <input type="checkbox" className="size-6" checked={invert} onChange={(e) => setInvert(e.target.checked)} />
            그림이 흑백 반대로 나오면 체크 (검정 바탕에 흰 글자로 나올 때)
          </label>
          <label className="flex items-center gap-3 text-base font-semibold">
            <input type="checkbox" className="size-6" checked={direction === 0} onChange={(e) => setDirection(e.target.checked ? 0 : 1)} />
            라벨이 거꾸로 나오면 체크
          </label>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1 font-semibold">
            한 번에 보내는 크기
            <select className={field} value={chunkSize} onChange={(e) => setChunkSize(Number(e.target.value))}>
              {[20, 100, 180, 512].map((n) => (
                <option key={n} value={n}>
                  {n}바이트
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 font-semibold">
            보내는 간격
            <select className={field} value={delayMs} onChange={(e) => setDelayMs(Number(e.target.value))}>
              {[0, 10, 30, 60].map((n) => (
                <option key={n} value={n}>
                  {n}ms
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="mt-4 font-semibold text-slate-600">미리보기 (실제 출력과 같은 그림이에요)</p>
        <canvas ref={canvasRef} className="mt-2 w-full max-w-xl border border-slate-400 bg-white" />
      </section>

      <section className={card}>
        <h2 className="mb-3 text-xl font-bold">3. 시험 출력</h2>
        <div className="flex flex-col gap-3">
          <button className={primary} disabled={!canPrint} onClick={printText}>
            ① 글자 시험 라벨 (영문·숫자만)
          </button>
          <button className={primary} disabled={!canPrint} onClick={printImage}>
            ② 한글 그림 시험 라벨 (상품·무게·시각)
          </button>
        </div>
        <p className="mt-3 text-slate-600">①이 나오면 프린터가 이 명령(TSPL)을 알아듣는 거예요. ②는 한글과 큰 숫자가 선명한지 보는 시험이에요. 그림이 크면 몇 초 걸려요.</p>
        {progress !== null && (
          <div className="mt-3" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-4 overflow-hidden rounded-full bg-slate-200">
              <div className="h-full bg-green-600" style={{ width: `${progress}%` }} />
            </div>
            <p className="mt-1 text-sm font-semibold text-slate-600">보내는 중 {progress}%</p>
          </div>
        )}
        <details className="mt-4">
          <summary className="cursor-pointer font-semibold text-slate-700">직접 명령 보내기 (고급)</summary>
          <textarea
            className={`${field} mt-2 font-mono`}
            rows={4}
            placeholder={'예:\nSIZE 100 mm,50 mm\nCLS\nTEXT 30,30,"3",0,1,1,"HELLO"\nPRINT 1,1'}
            value={raw}
            onChange={(e) => setRaw(e.target.value)}
          />
          <button className={`${outline} mt-2`} disabled={!canPrint || !raw.trim()} onClick={() => send('직접 쓴 명령', encodeRawCommand(raw))}>
            이 명령 보내기
          </button>
        </details>
      </section>

      <section className={card}>
        <h2 className="mb-3 text-xl font-bold">4. 기록</h2>
        <pre className="max-h-72 overflow-auto rounded-lg bg-slate-900 p-3 text-sm leading-relaxed whitespace-pre-wrap text-slate-100">
          {logLines.length ? logLines.join('\n') : '아직 기록이 없어요'}
        </pre>
        <div className="mt-3 flex flex-wrap gap-3">
          <button className={primary} disabled={!logLines.length} onClick={copyLog}>
            기록 복사
          </button>
          <button className={outline} disabled={!logLines.length} onClick={() => setLogLines([])}>
            기록 지우기
          </button>
        </div>
      </section>

      <ScaleTest />
    </main>
  );
}
