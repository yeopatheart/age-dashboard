'use client';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { bytesToText, escapeControl, hex4, takeLines, toHex, withTerminator, type SerialTerminator } from '@/lib/weighing/serial-format';
import { BAUD_RATES, DATA_BITS, PARITIES, getSerial, type SerialParity, type SerialPortLike } from '@/lib/weighing/web-serial';

// 저울 시험: RS-232C 지시계(A&D FA-150Ki 등)가 실제로 어떤 문자열을 보내는지 받아서 그대로 보여 준다.
// 시리얼(Web Serial)은 맥·윈도우의 크롬·엣지에서만 된다. 결과(기록)를 복사해서 개발자에게 보내면, 무게를 읽는 방식을 확정한다.

const subscribeNothing = () => () => {};
const errText = (e: unknown) => {
  if (e instanceof Error) {
    if (e.name === 'NotFoundError') return '기기를 고르지 않았어요 (NotFoundError)';
    return `${e.name}: ${e.message}`;
  }
  return String(e);
};

const btn = 'min-h-14 rounded-xl px-5 text-lg font-bold disabled:opacity-40';
const primary = `${btn} bg-[#003057] text-white`;
const outline = `${btn} border-2 border-[#003057] bg-white text-[#003057]`;
const field = 'min-h-12 w-full rounded-lg border border-slate-300 bg-white px-3 text-base';
const card = 'rounded-2xl border border-slate-200 bg-white p-5 shadow-sm';

const TERMINATORS: Array<{ value: SerialTerminator; label: string }> = [
  { value: 'crlf', label: 'CR+LF (\\r\\n)' },
  { value: 'cr', label: 'CR (\\r)' },
  { value: 'lf', label: 'LF (\\n)' },
  { value: 'none', label: '붙이지 않음' },
];

export function ScaleTest() {
  // 서버에서는 알 수 없어서 null, 브라우저에서 확인한다(화면이 어긋나지 않게 useSyncExternalStore).
  const supported = useSyncExternalStore(subscribeNothing, () => getSerial() !== null, () => null);

  // 값은 지시계의 설정과 같아야 한다. 아래 시작값은 A&D 계열 설명서에 흔한 값이며 FA-150Ki의 실제 값인지는 확인되지 않았다.
  const [baudRate, setBaudRate] = useState(2400);
  const [dataBits, setDataBits] = useState<7 | 8>(7);
  const [parity, setParity] = useState<SerialParity>('even');
  const [stopBits, setStopBits] = useState<1 | 2>(1);
  const [connected, setConnected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [portText, setPortText] = useState('');
  const [rxBytes, setRxBytes] = useState(0);
  const [lineCount, setLineCount] = useState(0);
  const [lastLine, setLastLine] = useState('');
  const [command, setCommand] = useState('');
  const [terminator, setTerminator] = useState<SerialTerminator>('crlf');
  const [logLines, setLogLines] = useState<string[]>([]);

  const portRef = useRef<SerialPortLike | null>(null);
  const readerRef = useRef<ReadableStreamDefaultReader<Uint8Array> | null>(null);
  const loopRef = useRef<Promise<void> | null>(null);
  const stopRef = useRef(false);
  const pendingRef = useRef('');
  const logBoxRef = useRef<HTMLPreElement>(null);

  const log = (message: string) => {
    const t = new Date();
    const time = `${t.toLocaleTimeString('ko-KR', { hour12: false })}.${String(t.getMilliseconds()).padStart(3, '0')}`;
    setLogLines((lines) => [...lines, `${time} ${message}`].slice(-400));
  };

  const onChunk = (bytes: Uint8Array) => {
    const text = bytesToText(bytes);
    log(`받음 ${bytes.length}바이트: ${escapeControl(text)} | ${toHex(bytes)}`);
    setRxBytes((n) => n + bytes.length);
    const { lines, rest } = takeLines(pendingRef.current, text);
    pendingRef.current = rest;
    if (lines.length > 0) {
      setLineCount((n) => n + lines.length);
      setLastLine(lines[lines.length - 1]);
    }
  };

  // 포트가 열려 있는 동안 계속 읽는다. 패리티·프레이밍 오류 같은 일시 오류는 포트가 살아 있으므로 새 reader로 이어 읽고, 케이블이 뽑히면 readable이 null이 되어 끝난다.
  const runLoop = async (port: SerialPortLike) => {
    while (port.readable && !stopRef.current) {
      const reader = port.readable.getReader();
      readerRef.current = reader;
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          if (value && value.length > 0) onChunk(value);
        }
      } catch (e) {
        log(`받는 중 오류: ${errText(e)}`);
      } finally {
        reader.releaseLock();
        readerRef.current = null;
      }
    }
    try {
      await port.close();
    } catch {
      // 이미 닫혔거나 케이블이 뽑힌 경우
    }
    portRef.current = null;
    setConnected(false);
    log(stopRef.current ? '연결을 끊었어요' : '연결이 끊겼어요 (케이블이 빠졌는지 확인하세요)');
  };

  const connect = async () => {
    const serial = getSerial();
    if (!serial) return;
    setBusy(true);
    try {
      log('저울(시리얼 기기)을 고르는 창을 엽니다');
      const port = await serial.requestPort();
      const info = port.getInfo();
      const name = `USB 제조사 ${hex4(info.usbVendorId)} · 제품 ${hex4(info.usbProductId)}`;
      log(`고른 기기: ${name}`);
      await port.open({ baudRate, dataBits, stopBits, parity, flowControl: 'none' });
      stopRef.current = false;
      pendingRef.current = '';
      portRef.current = port;
      setPortText(name);
      setConnected(true);
      setRxBytes(0);
      setLineCount(0);
      setLastLine('');
      log(`연결됐어요 (${baudRate}bps · ${dataBits}비트 · 패리티 ${parity} · 정지 ${stopBits}비트)`);
      loopRef.current = runLoop(port);
    } catch (e) {
      log(errText(e));
    } finally {
      setBusy(false);
    }
  };

  const disconnect = async () => {
    stopRef.current = true;
    try {
      await readerRef.current?.cancel();
    } catch {
      // 이미 끝난 reader
    }
    await loopRef.current;
  };

  const sendCommand = async () => {
    const port = portRef.current;
    if (!port?.writable || !command) return;
    const text = withTerminator(command, terminator);
    const writer = port.writable.getWriter();
    try {
      await writer.write(new TextEncoder().encode(text));
      log(`보냄: ${escapeControl(text)}`);
    } catch (e) {
      log(`보내지 못했어요: ${errText(e)}`);
    } finally {
      writer.releaseLock();
    }
  };

  const copyLog = async () => {
    try {
      await navigator.clipboard.writeText(logLines.join('\n'));
      log('기록을 복사했어요');
    } catch (e) {
      log(`복사 실패: ${errText(e)}`);
    }
  };

  // 계속 받는(스트림) 방식에서는 기록이 빠르게 쌓이므로 항상 맨 아래(가장 최근)를 보여 준다.
  useEffect(() => {
    const box = logBoxRef.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, [logLines]);

  // 화면을 나가면 읽기를 멈춘다.
  useEffect(() => {
    return () => {
      stopRef.current = true;
      void readerRef.current?.cancel().catch(() => {});
    };
  }, []);

  const select = 'min-h-12 w-full rounded-lg border border-slate-300 bg-white px-3 text-base disabled:opacity-50';

  return (
    <section className={card}>
      <h2 className="mb-1 text-xl font-bold">저울 시험 (시리얼 케이블)</h2>
      <p className="mb-3 text-slate-600">저울(지시계)이 보내는 글자를 그대로 받아서 보여 줘요. 맥·윈도우의 크롬이나 엣지에서만 돼요.</p>

      {supported === false && (
        <p className="rounded-lg bg-amber-50 p-3 font-semibold text-amber-800">
          이 브라우저는 시리얼 연결을 지원하지 않아요. 맥·윈도우 컴퓨터의 크롬이나 엣지에서 이 주소를 열어 주세요. (아이폰·아이패드의 사파리·Bluefy는 안 돼요.)
        </p>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <label className="flex flex-col gap-1 font-semibold">
          속도 (보레이트)
          <select className={select} value={baudRate} disabled={connected} onChange={(e) => setBaudRate(Number(e.target.value))}>
            {BAUD_RATES.map((n) => (
              <option key={n} value={n}>
                {n} bps
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 font-semibold">
          데이터 비트
          <select className={select} value={dataBits} disabled={connected} onChange={(e) => setDataBits(Number(e.target.value) === 8 ? 8 : 7)}>
            {DATA_BITS.map((n) => (
              <option key={n} value={n}>
                {n}비트
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 font-semibold">
          패리티
          <select className={select} value={parity} disabled={connected} onChange={(e) => setParity(e.target.value as SerialParity)}>
            {PARITIES.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 font-semibold">
          정지 비트
          <select className={select} value={stopBits} disabled={connected} onChange={(e) => setStopBits(Number(e.target.value) === 2 ? 2 : 1)}>
            <option value={1}>1비트</option>
            <option value={2}>2비트</option>
          </select>
        </label>
      </div>
      <p className="mt-2 text-sm text-slate-500">값은 저울(지시계)의 설정과 같아야 해요. 처음 값은 A&amp;D 설명서에 흔한 값이고, FA-150Ki의 실제 값은 확인되지 않았어요.</p>

      <div className="mt-3 flex flex-wrap gap-3">
        <button className={primary} disabled={!supported || connected || busy} onClick={connect}>
          저울 연결 (기기 고르기)
        </button>
        <button className={outline} disabled={!connected} onClick={disconnect}>
          연결 끊기
        </button>
      </div>
      <p className="mt-3 text-lg">
        상태:{' '}
        <span className={connected ? 'font-bold text-green-700' : 'font-bold text-slate-500'}>{connected ? `연결됨 · ${portText}` : '연결 안 됨'}</span>
      </p>

      {connected && (
        <div className="mt-3 rounded-xl border-2 border-slate-300 bg-slate-50 p-4">
          <p className="font-semibold text-slate-600">
            받은 글자 {rxBytes}바이트 · {lineCount}줄
          </p>
          <p className="mt-1 min-h-10 font-mono text-3xl font-bold break-all text-[#003057]">{lastLine || '아직 받은 줄이 없어요'}</p>
          {rxBytes === 0 && (
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              아무것도 안 오면: ① 지시계가 PRINT 키를 눌러야 보내는 방식이거나 계속 보내는(스트림) 방식이 꺼져 있을 수 있어요. ② 속도·패리티가 지시계 설정과 다르면 안 오거나 깨져 보여요(기록에 오류가
              나와요). ③ 케이블이 지시계의 RS-232C 단자에 꽂혔는지 확인하세요.
            </p>
          )}
        </div>
      )}

      <details className="mt-3">
        <summary className="cursor-pointer font-semibold text-slate-700">명령 보내기 (고급: 설명서에 있는 명령만)</summary>
        <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-[1fr_auto]">
          <input className={`${field} font-mono`} placeholder="보낼 명령 글자" value={command} onChange={(e) => setCommand(e.target.value)} />
          <select className={select} value={terminator} onChange={(e) => setTerminator(e.target.value as SerialTerminator)}>
            {TERMINATORS.map((t) => (
              <option key={t.value} value={t.value}>
                끝에 {t.label}
              </option>
            ))}
          </select>
        </div>
        <button className={`${outline} mt-2`} disabled={!connected || !command} onClick={sendCommand}>
          이 명령 보내기
        </button>
      </details>

      <h3 className="mt-5 mb-2 text-lg font-bold">받은 기록</h3>
      <pre ref={logBoxRef} className="max-h-72 overflow-auto rounded-lg bg-slate-900 p-3 text-sm leading-relaxed whitespace-pre-wrap text-slate-100">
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
  );
}
