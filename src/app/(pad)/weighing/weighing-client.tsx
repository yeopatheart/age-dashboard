'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fakeGramWeightG, fakeWeightG } from '@/lib/weighing/fake-weight';
import { useFakeScale } from '@/lib/weighing/fake-scale';
import { ZERO_CHECK_G } from '@/lib/weighing/scale-reading';
import { useLiveRefresh } from '@/lib/realtime/use-live-refresh';
import { groupTiles, orderTiles, type ProductTile, type WeighLine, type WeighMethod } from '@/lib/weighing/lines';
import { diffLines, leftoversOf, reconcileRecords } from '@/lib/weighing/live';
import type { PadDay } from '@/lib/weighing/load-day';
import { boxNoOf, dropRecord, fishNow, fishPerWeighing, fitOf, gGoalG, gStatusOf, gTotalG, isLineDone, isTileDone, moveRecord, openLines, rankLines, swapRecords, type WeighRecord } from '@/lib/weighing/session';
import type { WeighLabelSettings } from '@/lib/weighing/label-settings';
import { labelStateOf, type LabelJob } from '@/lib/weighing/print-queue';
import { applyShortages, type Shortages } from '@/lib/weighing/shortage';
import { MAX_PIECES, shouldPersist } from '@/lib/weighing/store';
import { usePrinter } from '@/lib/weighing/use-printer';
import { serialScale, useSerialScale } from '@/lib/weighing/use-serial-scale';
import { CloseScreen } from './close-screen';
import { finishLine, markLabelPrinted, moveWeighing, saveShortages, saveWeighing, setWeighMethod, swapWeighings, voidWeighing } from './actions';
import { gLineItem, lineItem } from './customer-items';
import { GramScreen, methodText, MethodSheet } from './g-screens';
import { PadStage } from './pad-stage';
import { PadTools } from './pad-tools';
import { fmt, HelpSheet, Notice, PadModeContext, PadSettingsContext, PadTop } from './pad-ui';
import { NumberPad } from './number-pad';
import { PagerButtons, ProductPick } from './product-pick';
import { DeleteDialog, MoveDialog, RecordsSheet, recordText, type RecordActions } from './records-panel';
import { ShortageSheet } from './shortage-sheet';
import { DoneScreen, PlacedScreen, WaitScreen, WeighScreen, type LabelLine, type SaveState } from './weigh-screens';
import { WeightPad } from './weight-pad';

type Screen = { name: 'pick' } | { name: 'wait' | 'gram' | 'done'; key: string } | { name: 'placed'; key: string; recordId: string; afterDone: boolean };

// 화면 맨 위에 보이는 연습 상태 이름(오늘 주문을 저장하는 중이면 없다).
const MODE_LABEL = { live: null, past: '연습 · 지난 날짜', missing: 'DB 업데이트 필요' } as const;

// 이 화면에서 손댄 기록은 이 시간 동안 서버 값으로 덮지 않는다(새로 받는 데 걸리는 시간보다 넉넉하게).
const TOUCH_HOLD_MS = 15_000;
const NO_JOBS: LabelJob[] = [];

type SaveMap = Record<string, 'saving' | 'saved' | 'failed'>;

// 라벨이 프린터로 나갔고(printed) 기록도 서버에 저장됐을(saved) 때만 "나감" 표시를 기록에 남긴다.
// 라벨은 무게를 확정할 때 먼저 나가므로, 저장보다 먼저 나갔으면 저장이 끝난 뒤에 남긴다.
function markIfBoth(id: string, printed: Set<string>, saved: Set<string>) {
  if (printed.has(id) && saved.has(id)) void markLabelPrinted(id).catch(() => undefined); // 못 남겨도 라벨은 나간 것이다: 다음 접속 때 "안 뽑힌 라벨"로 한 번 더 물을 뿐이다
}

// 계량대 패드 본체. 오늘 주문에서 저울로 재거나 직접 입력한 무게는 담는 순간 서버에 저장하고(되돌리기도 서버에 반영), 가짜 저울 무게와 지난 날짜는 이 화면 안에서만 들고 있다.
// 저장은 뒤에서 순서대로 보낸다: 화면은 기다리지 않고, 실패한 건은 "저장 안 됨" 띠에 남겨 다시 저장할 수 있다.
export function WeighingClient({ initialDay, initialMethods, labelSettings, mode, orderDate, showTools, exitHref, settingsHref }: {
  initialDay: PadDay; // 화면을 열 때 받은 주문과 기록. 그 뒤로는 바뀔 때마다 따로 받는다
  initialMethods: Record<string, WeighMethod>; // 상품마다 정해 둔 g 주문 계량 방식
  labelSettings: WeighLabelSettings;
  mode: 'live' | 'past' | 'missing';
  orderDate: string; // 보고 있는 주문 날짜(YYYY-MM-DD)
  showTools: boolean; // 시험 도구(가짜 저울)는 관리자에게만 보인다
  exitHref: string | null; // "나가기"가 가는 메뉴. 열 수 있는 메뉴가 계량뿐인 계정은 null이라 버튼이 안 보인다
  settingsHref: string | null;
}) {
  const router = useRouter();
  const live = mode === 'live';
  const [padDay, setPadDay] = useState(initialDay); // 서버에서 가장 최근에 받은 주문과 기록
  const [offline, setOffline] = useState(false); // 마지막으로 다시 받기가 실패했다
  const { day, records: serverRecords } = padDay;
  const { undecided } = day;
  // 물량이 모자라 줄인 양을 반영한 주문 줄. 못 주는 고객은 양이 0이라 끝난 줄로 보인다.
  const { lines, cut } = useMemo(() => applyShortages(day.lines, padDay.shortages), [day.lines, padDay.shortages]);
  const unprinted = live ? padDay.unprinted : NO_JOBS;
  const real = useSerialScale();
  const fake = useFakeScale();
  const realOn = real.status === 'ready';
  const fakeOn = fake.connected && !realOn; // 실제 저울에서 무게가 들어오면 항상 실제 저울을 쓴다
  const scale = fakeOn ? fake : { connected: realOn, weightG: real.weightG, stable: real.stable };
  const [asked, setScreen] = useState<Screen>({ name: 'pick' });
  const [page, setPage] = useState(0);
  const [records, setRecords] = useState<WeighRecord[]>(initialDay.records);
  const [saveMap, setSaveMap] = useState<SaveMap>(() => Object.fromEntries(initialDay.records.map((r) => [r.id, 'saved' as const])));
  const [pickId, setPickId] = useState<string | null>(null); // 추천 대신 직접 고른 고객
  const [manualG, setManualG] = useState<number | null>(null); // 저울 대신 손으로 넣은 무게
  const [padOpen, setPadOpen] = useState(false); // 무게 입력 숫자 패드
  const [undoSeconds, setUndoSeconds] = useState(10);
  const [helpOpen, setHelpOpen] = useState(false);
  const [toast, setToast] = useState('');
  const [methods, setMethods] = useState<Record<string, WeighMethod>>(initialMethods);
  const [gPickId, setGPickId] = useState<string | null>(null); // g 주문에서 순서 대신 직접 고른 고객 줄
  const [basketCount, setBasketCount] = useState<number | null>(null); // 바구니째: 이번 바구니의 마리 수
  const [countOpen, setCountOpen] = useState(false);
  const [lastGId, setLastGId] = useState<string | null>(null); // "방금 것 지우기"로 지울 수 있는 g 주문 기록
  const [finishAsk, setFinishAsk] = useState<string | null>(null); // 주문과 다른데 끝내도 되는지 묻는 중인 줄
  const [recordsOpen, setRecordsOpen] = useState(false); // 담은 기록 모두 보기
  const [deleteId, setDeleteId] = useState<string | null>(null); // 지울지 묻는 중인 기록
  const [moveId, setMoveId] = useState<string | null>(null); // 옮길 고객을 고르는 중인 기록
  const [swapId, setSwapId] = useState<string | null>(null); // 맞바꿀 상대를 고르는 중인 기록
  const [changes, setChanges] = useState<{ id: string; text: string }[]>([]); // 이미 잰 주문의 수량이 바뀌었다는 알림
  const [pulled, setPulled] = useState<ReadonlySet<string>>(() => new Set()); // "꺼냈어요"를 누른 남은 것(새로고침하면 다시 묻는다)
  const [names, setNames] = useState(() => new Map(lines.map((l) => [l.itemId, l.customer]))); // 주문에서 빠진 뒤에도 고객 이름을 말할 수 있게
  const touched = useRef(new Map<string, number>()); // 이 화면에서 기록을 손댄 시각(ms). 그보다 옛 서버 값이 덮지 않게 한다
  const autoPick = useRef(false); // 지금 고객을 사람이 아니라 추천이 골랐는지
  const [closing, setClosing] = useState(false); // 오늘 마감 화면
  const [shortUnit, setShortUnit] = useState<WeighLine['unit'] | null>(null); // 물량 부족 창이 다루는 주문 단위
  const shortagesAt = useRef(0); // 물량 부족을 고친 시각(ms). 그보다 먼저 보낸 요청의 답은 옛 값이다
  const saveChain = useRef<Promise<void>>(Promise.resolve()); // 서버 요청을 순서대로 보낸다(담고 곧바로 되돌려도 저장이 먼저 간다)
  const placedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { printer, snap } = usePrinter();
  const undone = useRef(new Set<string>()); // 되돌린 기록: "나감" 표시를 남기지 않는다
  const gLabelIds = useRef(new Set<string>()); // g 주문(한 마리씩)이 줄 세운 라벨: 담은 뒤에도 나왔다고 알린다
  const pendingLabel = useRef<LabelJob | null>(null); // 무게를 확정하면서 이미 줄 세운 라벨(아직 담기 전). 담으면 그 기록의 라벨이 된다
  const printedIds = useRef(new Set<string>()); // 프린터로 나간 라벨
  const savedIds = useRef(new Set(initialDay.records.map((r) => r.id))); // 서버에 저장된 기록(처음 불러온 기록은 이미 저장돼 있다)
  const peelUntil = useRef(0); // "라벨을 떼 주세요" 안내를 보여 주는 동안 다른 안내가 덮어쓰지 않게 한다(ms)
  const [skipRecovery, setSkipRecovery] = useState(false); // "안 뽑힌 라벨" 안내를 이번에는 그만둔다
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showToast = useCallback((message: string, ms = 2200) => {
    setToast(message);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), ms);
  }, []);
  useEffect(() => {
    printer.setSettings(labelSettings);
    printer.setOnPrinted((id) => {
      printedIds.current.add(id);
      markIfBoth(id, printedIds.current, savedIds.current);
      if ((pendingLabel.current?.id === id || gLabelIds.current.has(id)) && new Date().getTime() > peelUntil.current) showToast('✓ 라벨 보냈어요 · 나오면 생선에 붙여 주세요', 3000); // 아직 담기 전: 담았어요 화면이 없으니 여기서 알린다
    });
    return () => printer.setOnPrinted(null);
  }, [printer, labelSettings, showToast]);
  // 프린터는 이 화면을 나가도 계속 보낸다. 나가 있는 동안 나간 라벨은 돌아왔을 때 기록에 남긴다.
  useEffect(() => {
    const { printedIds: done } = printer.getSnapshot();
    unprinted.filter((j) => done.includes(j.id)).forEach((j) => void markLabelPrinted(j.id).catch(() => undefined));
  }, [printer, unprinted]);
  // 주문 목록이 바뀌면 이 화면도 서버에서 다시 받는다(주문 목록과 같은 실시간 연동). 지난 날짜는 연습이라 따라가지 않는다.
  const scope = useMemo(() => ({ orderDate, dailyIds: new Set(day.dailyIds), itemIds: new Set(day.itemIds) }), [orderDate, day]);
  const reload = useCallback(async () => {
    const askedAt = new Date().getTime();
    try {
      const response = await fetch(`/api/weighing/day?date=${orderDate}`, { cache: 'no-store', signal: AbortSignal.timeout(15_000) });
      if (!response.ok || !response.headers.get('content-type')?.includes('json')) throw new Error(String(response.status)); // 로그인이 풀리면 로그인 화면(HTML)이 온다
      const next = (await response.json()) as PadDay;
      setPadDay((current) => (askedAt < shortagesAt.current ? { ...next, shortages: current.shortages } : next));
      setOffline(false);
    } catch {
      setOffline(true); // 화면은 그대로 두고 알린다. 다음 신호나 15초 뒤에 다시 받는다
    }
  }, [orderDate]);
  const { status: liveStatus } = useLiveRefresh(live, undefined, scope, reload);
  useEffect(() => {
    if (!live || !offline) return;
    const timer = setInterval(() => void reload(), 15_000);
    return () => clearInterval(timer);
  }, [live, offline, reload]);
  // 무게만 정해지고 담지 않은 채 나가면 그 라벨은 뽑지 않는다.
  useEffect(
    () => () => {
      if (pendingLabel.current) printer.cancel(pendingLabel.current.id);
    },
    [printer],
  );
  useEffect(
    () => () => {
      if (placedTimer.current) clearTimeout(placedTimer.current);
      if (toastTimer.current) clearTimeout(toastTimer.current);
    },
    [],
  );

  const tiles = useMemo(() => groupTiles(lines), [lines]);
  const ordered = [
    ...orderTiles(tiles, (t) => isTileDone(t, records)),
    // 수량이 모두 미정인 상품: 아직 잴 수 없지만 주문 목록과 상품이 같아야 하므로 빈 칸으로 보여 준다.
    ...Object.keys(undecided).filter((name) => !tiles.some((t) => t.name === name)).map((name): ProductTile => ({ key: `undecided|${name}`, name, lines: [] })),
  ];
  const tileOf = (key: string): ProductTile | undefined => tiles.find((t) => t.key === key);

  const enqueue = (task: () => Promise<void>) => {
    saveChain.current = saveChain.current.then(task).catch(() => undefined);
  };
  // 한 건을 서버에 저장한다. 실패하면 'failed'로 남겨 다시 저장할 수 있게 한다(화면의 기록은 그대로 둔다).
  // 라벨은 무게를 확정할 때 이미 줄 세웠으므로(startLabel) 여기서는 저장만 하고, 라벨이 나간 기록이면 "나감" 표시를 남긴다.
  const persist = (record: WeighRecord) => {
    setSaveMap((map) => ({ ...map, [record.id]: 'saving' }));
    enqueue(async () => {
      const result = await saveWeighing({ id: record.id, orderItemId: record.itemId, grams: record.grams, boxNo: record.boxNo, manual: record.manual, pieces: record.pieces, fish: record.fish }).catch(() => ({ error: '인터넷이 끊겼어요' }));
      touched.current.set(record.id, new Date().getTime());
      setSaveMap((map) => (record.id in map ? { ...map, [record.id]: result.error ? 'failed' : 'saved' } : map)); // 그 사이 되돌렸으면 건드리지 않는다
      if (result.error) showToast(result.error);
      else if (!undone.current.has(record.id)) {
        savedIds.current.add(record.id);
        markIfBoth(record.id, printedIds.current, savedIds.current);
      }
    });
  };
  // 확정한 무게의 라벨을 거둔다(무게를 고치거나 취소하거나 화면을 떠날 때). 이미 나갔으면 붙인 라벨을 떼라고 알린다.
  const retireLabel = (message = '붙인 라벨은 떼 주세요'): boolean => {
    const current = pendingLabel.current;
    if (!current) return false;
    pendingLabel.current = null;
    printedIds.current.delete(current.id);
    const peel = printer.cancel(current.id);
    if (peel) {
      peelUntil.current = new Date().getTime() + 6000;
      showToast(message, 6000);
    }
    return peel;
  };
  // 무게를 확정하는 순간(저울이 안정됐을 때, 입력할게요) 라벨을 줄 세운다. 담을게요는 저장과 고객 배정이다.
  // 아직 담지 않은 앞 라벨이 있으면 거두고 새로 뽑는다.
  const startLabel = (product: string, grams: number) => {
    if (!shouldPersist(live, true)) return;
    const peeled = retireLabel('앞 라벨은 떼고, 새로 나오는 라벨을 붙여 주세요');
    const job: LabelJob = { id: crypto.randomUUID(), product, grams, measuredAt: new Date().getTime() };
    pendingLabel.current = job;
    printer.enqueue(job);
    if (!peeled && snap.status === 'ready') showToast('라벨 보내는 중…', 3000);
  };
  const touch = (...ids: string[]) => ids.forEach((id) => touched.current.set(id, new Date().getTime()));
  const failed = records.filter((r) => saveMap[r.id] === 'failed');
  const retryFailed = () => failed.forEach((r) => persist(r));
  const failedCount = failed.length;
  // 담았어요 화면의 라벨 한 줄
  const labelLineOf = (id: string): LabelLine | null => {
    const state = labelStateOf(snap, id);
    if (state === 'printed') return { text: '✓ 라벨 보냈어요 · 나오면 생선에 붙여 주세요', tone: 'ok' };
    if (state === 'printing') return { text: '라벨 보내는 중…', tone: 'wait' };
    if (state === 'failed') return { text: '라벨 안 나옴 · 프린터를 확인해 주세요', tone: 'bad' };
    if (state === 'queued' || saveMap[id] === 'saving') return { text: snap.status === 'ready' ? '라벨 대기 중' : '라벨 대기 중 · 프린터를 연결해 주세요', tone: 'wait' };
    return null;
  };
  // 저장은 됐는데 라벨이 안 나간 기록(프린터가 꺼져 있었거나 화면을 닫았을 때)
  const queuedIds = new Set(snap.queue.map((j) => j.id));
  const recoverable = skipRecovery ? [] : unprinted.filter((j) => records.some((r) => r.id === j.id) && !snap.printedIds.includes(j.id) && !queuedIds.has(j.id));
  const printerProblem = snap.status === 'ready' ? snap.failedId !== null : snap.queue.length > 0 || snap.message !== '';
  const printerWord = snap.status === 'connecting' ? '프린터 연결 중…' : snap.status === 'unsupported' ? '이 브라우저는 프린터를 못 써요' : '프린터 꺼짐';
  // 저장 못 한 기록이 있는데 창을 닫거나 새로고침하면 사라지므로 한 번 묻는다.
  useEffect(() => {
    if (failedCount === 0) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [failedCount]);
  const clearPlacedTimer = () => {
    if (placedTimer.current) clearTimeout(placedTimer.current);
    placedTimer.current = null;
  };

  // 현재 화면의 저울·추천 상태
  const tile = asked.name === 'pick' ? undefined : tileOf(asked.key);
  // 주문이 바뀌어 상품이 다시 열리거나(새 주문), 끝나거나(남은 주문 취소), 없어지면(모두 취소) 화면도 따라간다.
  // 마리 수 주문(wait: 무게를 먼저 재고 고객을 고른다)과 무게 주문(gram: 고객을 정하고 담는다)은 한 상품 안에서 남은 쪽으로 이어진다.
  const openAll = tile ? openLines(tile, records) : [];
  const openMi = openAll.filter((l) => l.unit === 'mi');
  const openKg = openAll.filter((l) => l.unit === 'kg');
  const screen: Screen = !tile
    ? { name: 'pick' }
    : asked.name === 'placed'
      ? asked
      : openAll.length === 0
        ? { name: 'done', key: tile.key }
        : { name: openKg.length === 0 || (openMi.length > 0 && asked.name !== 'gram') ? 'wait' : 'gram', key: tile.key };
  const open = screen.name === 'gram' ? openKg : openMi; // 지금 화면에서 담는 고객들
  const leftovers = leftoversOf(records, lines);
  const tileLeftovers = leftovers.filter((r) => r.product === tile?.name);
  const manual = manualG !== null; // 손으로 넣은 무게가 있으면 저울 값보다 우선한다(저울이 끊겨도 쓸 수 있다)
  const hasFish = manual || (scale.connected && scale.weightG >= ZERO_CHECK_G);
  const phase = !hasFish ? 'idle' : manual || scale.stable ? 'rec' : 'measuring';
  const weightG = manual ? manualG : scale.weightG;
  const ranked = hasFish ? rankLines(open, weightG, records) : [];
  const chosen = ranked.find((r) => r.line.itemId === pickId) ?? ranked[0] ?? null;

  const gMethod: WeighMethod | null = tile ? (methods[tile.name] ?? null) : null;
  const gLine: WeighLine | undefined = screen.name === 'gram' ? (open.find((l) => l.itemId === gPickId) ?? open[0]) : undefined;
  // 담으려던 고객의 줄이 없어졌다(취소되거나 다른 기기에서 끝남). 추천이 말없이 다음 고객으로 넘어가면 엉뚱한 고객에게 담기므로 멈추고 묻는다.
  const aim = asked.name === 'gram' ? gPickId : asked.name === 'wait' && phase === 'rec' ? pickId : null;
  const lost = aim !== null && !openAll.some((l) => l.itemId === aim);
  const zeroCheck = !manual && scale.connected && scale.weightG > 0 && scale.weightG < ZERO_CHECK_G;
  const deleting = records.find((r) => r.id === deleteId);
  const moving = records.find((r) => r.id === moveId);
  const clearGram = () => {
    setBasketCount(null);
    setCountOpen(false);
    setGPickId(null);
    setLastGId(null);
    setFinishAsk(null);
  };

  // 계량 메뉴를 나간다. 저장 못 한 기록은 이 화면에만 있어서, 남아 있으면 나가지 않고 알린다.
  const leave = () => {
    if (failedCount > 0) showToast('저장 안 된 기록이 있어요. [다시 저장]을 먼저 눌러 주세요', 5000);
    else if (Object.values(saveMap).includes('saving')) showToast('저장하는 중이에요. 잠시 뒤 다시 눌러 주세요');
    else if (exitHref) router.push(exitHref);
  };

  // "주문이 빠졌어요"를 확인한 뒤: 화면에 말해 준 다음 고객으로 넘어간다.
  const leaveLost = () => {
    autoPick.current = true;
    setScreen(screen);
    setGPickId(screen.name === 'gram' ? (openKg[0]?.itemId ?? null) : null);
    setPickId(screen.name === 'wait' ? (ranked[0]?.line.itemId ?? null) : null);
  };
  // 주문에서 빠졌는데 아직 꺼내지 않은 생선. 한 고객·상품씩 알린다.
  const toPull = live ? leftovers.filter((r) => !pulled.has(r.id)) : [];
  const pullNow = toPull.filter((r) => r.customer === toPull[0].customer && r.product === toPull[0].product);

  const goHome = () => {
    clearPlacedTimer();
    retireLabel();
    fake.remove();
    setManualG(null);
    setPadOpen(false);
    setPickId(null);
    setSwapId(null);
    clearGram();
    setScreen({ name: 'pick' });
  };

  // 무게가 정해진 순간 추천한 고객을 붙잡아 둔다: 박스에 넣는 사이 주문이 바뀌어도 화면의 고객이 말없이 바뀌지 않는다.
  const aimAt = (candidates: WeighLine[], grams: number) => {
    autoPick.current = true;
    setPickId(rankLines(candidates, grams, records)[0]?.line.itemId ?? null);
  };

  const openTile = (target: ProductTile) => {
    retireLabel();
    fake.remove();
    setManualG(null);
    setPickId(null);
    clearGram();
    const left = openLines(target, records);
    const mi = left.filter((l) => l.unit === 'mi');
    setScreen({ name: left.length === 0 ? 'done' : mi.length > 0 ? 'wait' : 'gram', key: target.key });
    if (left.length === 0) return;
    if (mi.length === 0) setGPickId(left[0].itemId);
    if (!real.stable) return;
    // 상품을 고르기 전에 이미 올려 둔 생선
    if (mi.length > 0) aimAt(mi, real.weightG);
    if (mi.length > 0 || methods[target.name] === 'piece') startLabel(target.name, real.weightG);
  };

  // 담고 나면 저울은 비어 있는 것으로 본다. 실제 저울에서는 그 생선을 내릴 때까지 무시한다.
  const emptyScale = () => {
    fake.remove();
    serialScale.spend();
  };

  const save = (line: WeighLine, grams: number) => {
    if (screen.name !== 'wait') return;
    const pending = pendingLabel.current;
    const matched = pending !== null && pending.grams === grams ? pending : null; // 무게를 확정할 때 이미 나간(또는 줄 선) 라벨
    const record: WeighRecord = { id: matched?.id ?? crypto.randomUUID(), itemId: line.itemId, product: line.product.trim(), customer: line.customer, grams, boxNo: boxNoOf(line, records) ?? 0, manual, pieces: null, fish: fishNow(line, records), closes: false, at: new Date().getTime(), edited: false };
    if (shouldPersist(live, manual || !fakeOn)) {
      persist(record);
      pendingLabel.current = null; // 그 라벨은 이제 이 기록의 것이다
      // 라벨 없이 담는 경우(되돌린 무게를 그대로 다시 담을 때)에는 지금 줄 세운다.
      if (!matched) printer.enqueue({ id: record.id, product: line.product, grams, measuredAt: new Date().getTime() });
    }
    const nextRecords = [...records, record];
    const afterDone = openLines(tile as ProductTile, nextRecords).length === 0;
    setRecords(nextRecords);
    emptyScale();
    setManualG(null);
    setPickId(null);
    setScreen({ name: 'placed', key: screen.key, recordId: record.id, afterDone });
    clearPlacedTimer();
    const key = screen.key;
    placedTimer.current = setTimeout(() => setScreen(afterDone ? { name: 'done', key } : { name: 'wait', key }), undoSeconds * 1000);
  };

  // 안정된 무게가 있을 때만 담는다. 안정되기 전에 내리면(phase가 measuring) 그냥 취소다.
  const confirm = () => {
    if (phase === 'rec' && chosen && !lost) save(chosen.line, weightG);
  };
  const enterManual = (grams: number) => {
    setManualG(grams);
    setPadOpen(false);
    if (screen.name === 'wait' && (pickId === null || autoPick.current)) aimAt(open, grams);
    if (screen.name === 'gram' && gLine) setGPickId(gLine.itemId);
    // 바구니째는 라벨이 없고, 같은 무게를 다시 넣으면 이미 나온 라벨을 그대로 쓴다.
    if (tile && (screen.name === 'wait' || gMethod === 'piece') && pendingLabel.current?.grams !== grams) startLabel(tile.name, grams);
  };

  // ───────── g 주문 ─────────
  // 재는 방식을 정하거나 바꾼다. 앞에 담은 기록은 그대로 두고 다음 생선부터 새 방식으로 잰다. 저울에 올려 둔 것도 그대로 이어서 잰다.
  const chooseMethod = (method: WeighMethod) => {
    if (!tile) return;
    const { name } = tile;
    if (gMethod !== null) showToast(`이제부터 ${methodText(method)} 재요 · 앞에 담은 기록은 그대로예요`, 4000);
    setMethods((m) => ({ ...m, [name]: method }));
    setBasketCount(null);
    if (method === 'basket') retireLabel(); // 바구니째는 라벨이 없다
    else if (phase === 'rec' && !pendingLabel.current) startLabel(name, weightG);
    if (mode !== 'missing') {
      enqueue(async () => {
        const result = await setWeighMethod(name, method).catch(() => ({ error: '인터넷이 끊겼어요' }));
        if (result.error) showToast(`재는 방식을 서버에 저장하지 못했어요: ${result.error}`);
      });
    }
  };

  // 같은 상품 안에서 고객을 고른다. 그 고객의 주문 단위에 맞는 화면으로 바뀌고, 저울에 올려 둔 생선은 그대로 이어진다.
  const pickCustomer = (itemId: string) => {
    const line = openAll.find((l) => l.itemId === itemId);
    if (!line || !tile) return;
    autoPick.current = false;
    setBasketCount(null);
    if (line.unit === 'kg') {
      setPickId(null);
      setGPickId(itemId);
      setScreen({ name: 'gram', key: tile.key });
      if (gMethod === 'basket') retireLabel();
    } else {
      setGPickId(null);
      setPickId(itemId);
      setScreen({ name: 'wait', key: tile.key });
      if (phase === 'rec' && !pendingLabel.current) startLabel(tile.name, weightG); // 바구니째 재던 것을 마리 수 고객에게 담을 때
    }
  };

  const saveG = (grams: number) => {
    if (screen.name !== 'gram' || !tile || !gLine || !gMethod || lost) return;
    const basket = gMethod === 'basket';
    if (basket && basketCount === null) return;
    const pending = pendingLabel.current;
    const matched = !basket && pending !== null && pending.grams === grams ? pending : null; // 무게를 확정할 때 이미 줄 선 라벨
    const record: WeighRecord = { id: matched?.id ?? crypto.randomUUID(), itemId: gLine.itemId, product: gLine.product.trim(), customer: gLine.customer, grams, boxNo: gLine.boxes[0] ?? 0, manual, pieces: basket ? basketCount : null, fish: null, closes: false, at: new Date().getTime(), edited: false };
    if (shouldPersist(live, manual || !fakeOn)) {
      persist(record);
      pendingLabel.current = null;
      if (!basket) {
        gLabelIds.current.add(record.id);
        if (!matched) printer.enqueue({ id: record.id, product: tile.name, grams, measuredAt: new Date().getTime() });
      }
    }
    setRecords((list) => [...list, record]);
    emptyScale();
    setManualG(null);
    setBasketCount(null);
    setLastGId(record.id);
    showToast(`✓ 담았어요 · ${fmt(grams)}g${basket ? ` · ${basketCount}마리` : ''}`, 1800);
  };

  // ───────── 저울에서 일어난 일 ─────────
  // 무게가 정해진 생선을 담을게요를 누르지 않고 내렸을 때: 보고 있던 고객에게 담는다.
  // 손으로 넣은 무게는 "내리는" 동작이 없어서 담을게요를 눌러야 담긴다. 바구니째는 마리 수가 필요해서 버튼으로만 담는다.
  const lifted = (grams: number) => {
    if (manual) return;
    const ranking = rankLines(open, grams, records);
    const target = ranking.find((r) => r.line.itemId === pickId) ?? ranking[0];
    if (lost) {
      retireLabel();
      showToast(`⚠ ${names.get(aim ?? '') ?? '담던 고객'} 주문이 빠져서 담지 않았어요 · ${fmt(grams)}g을 다시 올려 다른 고객에게 담아 주세요`, 12000);
    } else if (padOpen) retireLabel(); // 무게를 고치려던 참이면 담지 않는다
    else if (screen.name === 'gram' && gLine && gMethod === 'piece') saveG(grams);
    else if (screen.name === 'wait' && target) save(target.line, grams);
    else retireLabel();
  };
  // 시험 도구의 "저울에서 내리기"
  const takeOff = () => {
    if (phase === 'rec') lifted(scale.weightG);
    fake.remove();
  };

  // 실제 저울의 무게가 정해졌을 때 라벨을 줄 세운다. 담았어요 화면이면 되돌리기 시간을 기다리지 않고 다음 생선으로 넘어간다.
  const settled = (grams: number) => {
    if (manual || padOpen || !tile) return;
    if (screen.name === 'placed') {
      clearPlacedTimer();
      setScreen({ name: openMi.length > 0 ? 'wait' : openKg.length > 0 ? 'gram' : 'done', key: screen.key });
      if (openMi.length > 0) aimAt(openMi, grams);
      else if (openKg.length > 0) setGPickId(openKg[0].itemId);
      if (openMi.length > 0 || (openKg.length > 0 && gMethod === 'piece')) startLabel(tile.name, grams);
    } else if (screen.name === 'wait' || (screen.name === 'gram' && gMethod === 'piece')) {
      startLabel(tile.name, grams);
      if (screen.name === 'wait' && (pickId === null || autoPick.current)) aimAt(open, grams); // 사람이 고른 고객은 그대로 둔다
    }
    if (screen.name === 'gram' && gLine) setGPickId(gLine.itemId);
  };
  useEffect(() => serialScale.start(), []);

  // ───────── 주문·기록이 다른 곳에서 바뀌었을 때 ─────────
  const applyServer = useRef<() => void>(() => undefined);
  const seenLines = useRef(day.lines);
  useEffect(() => {
    applyServer.current = () => {
      const diff = diffLines(seenLines.current, day.lines);
      seenLines.current = day.lines;
      setNames((map) => new Map([...map, ...lines.map((l) => [l.itemId, l.customer] as const)]));
      const now = new Date().getTime();
      const keep = new Set(records.filter((r) => saveMap[r.id] !== 'saved' || now - (touched.current.get(r.id) ?? 0) < TOUCH_HOLD_MS).map((r) => r.id));
      const next = reconcileRecords(records, serverRecords, keep, undone.current);
      setRecords(next);
      const added = next.filter((r) => !records.includes(r) && !(r.id in saveMap));
      added.forEach((r) => savedIds.current.add(r.id));
      if (added.length > 0) setSaveMap((map) => ({ ...map, ...Object.fromEntries(added.map((r) => [r.id, 'saved' as const])) }));

      const weighed = new Set(next.map((r) => r.itemId));
      const amount = (l: WeighLine) => (l.unit === 'kg' ? `${fmt(gGoalG(l))}g` : `${fmt(l.quantity)}미`);
      const changed = diff.changed.filter((c) => weighed.has(c.after.itemId));
      if (changed.length > 0)
        setChanges((list) => [
          ...list.filter((x) => !changed.some((c) => c.after.itemId === x.id)),
          ...changed.map((c) => ({ id: c.after.itemId, text: `${c.after.customer} ${c.after.product} 주문이 ${amount(c.before)}에서 ${amount(c.after)}로 바뀌었어요` })),
        ]);
      // 지금 열어 둔 상품의 다른 변경은 잠깐만 알린다(남은 양과 고객 목록은 이미 새 값이다).
      const here = (l: WeighLine) => l.product.trim() === tile?.name;
      const news = [
        ...diff.added.filter(here).map((l) => `${l.customer} ${amount(l)} 추가`),
        ...diff.removed.filter((l) => here(l) && !weighed.has(l.itemId)).map((l) => `${l.customer} 빠짐`),
        ...diff.changed.filter((c) => here(c.after) && !weighed.has(c.after.itemId)).map((c) => `${c.after.customer} ${amount(c.before)} → ${amount(c.after)}`),
      ];
      if (news.length > 0) showToast(`주문이 바뀌었어요 · ${news.slice(0, 2).join(', ')}${news.length > 2 ? ` 외 ${news.length - 2}건` : ''}`, 6000);
    };
  });
  useEffect(() => {
    const timer = setTimeout(() => applyServer.current(), 0);
    return () => clearTimeout(timer);
  }, [day.lines, serverRecords]);

  useEffect(() => {
    serialScale.setHandlers({ onSettle: settled, onLift: lifted });
    return () => serialScale.setHandlers(null);
  });

  const closeLine = (itemId: string) => {
    const last = [...records].reverse().find((r) => r.itemId === itemId);
    setFinishAsk(null);
    if (!last || !tile) return;
    const next = records.map((r) => (r.id === last.id ? { ...r, closes: true } : r));
    setRecords(next);
    setGPickId(openLines(tile, next).find((l) => l.unit === 'kg')?.itemId ?? null);
    setLastGId(null);
    touch(last.id);
    if (last.id in saveMap) {
      enqueue(async () => {
        const result = await finishLine(itemId).catch(() => ({ error: '인터넷이 끊겼어요' }));
        if (result.error) showToast(`끝낸 줄을 서버에 알리지 못했어요: ${result.error}`);
      });
    }
    if (openLines(tile, next).length === 0) setScreen({ name: 'done', key: tile.key });
  };
  // 주문과 다르게 담았으면 끝내기 전에 한 번 묻는다.
  const askFinish = (line: WeighLine) => {
    const total = gTotalG(records, line.itemId);
    if (gStatusOf(gGoalG(line), total, 1) === 'ok') closeLine(line.itemId);
    else setFinishAsk(line.itemId);
  };

  // 기록 하나를 지운다(되돌리기, 방금 것 지우기, 담은 기록의 X). 아직 줄 서 있던 라벨은 조용히 빠지고, 이미 나갔으면 붙인 라벨을 떼라고 알린다.
  const removeRecord = (record: WeighRecord): WeighRecord[] => {
    const next = dropRecord(records, record.id);
    setRecords(next);
    touch(...next.filter((r) => !records.includes(r)).map((r) => r.id));
    undone.current.add(record.id);
    const printedBefore = serverRecords.some((r) => r.id === record.id) && record.pieces === null && !unprinted.some((j) => j.id === record.id); // 화면을 열기 전에 나간 라벨
    if (printer.cancel(record.id) || printedBefore) showToast('붙인 라벨은 떼 주세요', 6000);
    if (live && record.id in saveMap) {
      setSaveMap((map) => Object.fromEntries(Object.entries(map).filter(([id]) => id !== record.id)));
      enqueue(async () => {
        const result = await voidWeighing(record.id).catch(() => ({ error: '인터넷이 끊겼어요' }));
        if (result.error) showToast(`지운 기록을 서버에 알리지 못했어요: ${result.error}`, 6000);
      });
    }
    return next;
  };

  const undoG = () => {
    const record = records.find((r) => r.id === lastGId);
    if (!record) return;
    setLastGId(null);
    serialScale.takeBack(); // 아직 저울에 있으면 다시 담을 수 있게
    removeRecord(record);
  };

  const undo = () => {
    if (screen.name !== 'placed') return;
    clearPlacedTimer();
    const record = records.find((r) => r.id === screen.recordId);
    if (record) {
      removeRecord(record);
      autoPick.current = false;
      setPickId(record.itemId);
      if (record.manual) setManualG(record.grams); // 손으로 넣은 무게는 그 값을 그대로 되살린다
      else if (fakeOn) fake.put(record.grams); // 되돌리면 그 생선이 다시 저울에 올라간 것처럼 본다
      else serialScale.takeBack(); // 아직 저울에 있으면 그 무게가 다시 보이고, 내렸으면 다시 올리기를 기다린다
    }
    setScreen({ name: 'wait', key: screen.key });
  };

  // 끝난 고객의 기록을 지우거나 옮기면 그 고객이 다시 열려 맨 앞 차례가 된다. 담던 고객이 말없이 바뀌지 않게 붙잡아 둔다.
  const keepCustomer = () => {
    if (screen.name === 'gram' && gLine) setGPickId(gLine.itemId);
  };

  // 담은 기록의 X에서 "지울게요". 끝난 상품이었으면 남은 고객이 생겨 다시 재는 화면이 된다.
  const confirmDelete = (record: WeighRecord) => {
    setDeleteId(null);
    setSwapId(null);
    keepCustomer();
    if (record.id === lastGId) setLastGId(null);
    removeRecord(record);
  };

  // 옮기거나 맞바꾼 기록을 화면에 먼저 반영하고 서버에 알린다. 서버가 거절하면 원래대로 돌린다.
  // 저장된 기록과 저장 안 된 기록(시험 무게, 저장 실패)은 섞어 고칠 수 없다: 화면과 서버가 달라진다.
  const applyEdit = (ids: string[], next: WeighRecord[], message: string, send: () => Promise<{ error: string | null }>) => {
    const states = ids.map((id) => (live && id in saveMap ? saveMap[id] : 'local'));
    if (states.includes('failed')) {
      showToast('저장 안 된 기록이에요. [다시 저장]을 먼저 눌러 주세요', 5000);
      return false;
    }
    const onServer = states.some((s) => s !== 'local');
    if (onServer && states.includes('local')) {
      showToast('시험 무게는 실제 기록과 바꿀 수 없어요', 5000);
      return false;
    }
    const before = new Map(records.filter((r) => !next.includes(r)).map((r) => [r.id, r]));
    setRecords(next);
    touch(...before.keys());
    setLastGId(null);
    showToast(message, message.startsWith('⚠') ? 6000 : 3000);
    if (onServer)
      enqueue(async () => {
        const result = await send().catch(() => ({ error: '인터넷이 끊겼어요' }));
        before.forEach((_, id) => touched.current.set(id, new Date().getTime()));
        if (!result.error) return;
        setRecords((list) => list.map((r) => before.get(r.id) ?? r));
        showToast(`고치지 못해서 원래대로 돌렸어요: ${result.error}`, 8000);
      });
    return true;
  };
  // 고친 뒤 요구 크기(미)나 주문 무게(끝낸 g 주문)와 안 맞는 고객 이름
  const misfits = (next: WeighRecord[], ids: string[]): string[] =>
    ids.flatMap((id) => {
      const record = next.find((r) => r.id === id);
      const line = record && lines.find((l) => l.itemId === record.itemId);
      if (!line) return [];
      const bad = line.unit === 'kg' ? isLineDone(line, next) && gStatusOf(gGoalG(line), gTotalG(next, line.itemId), 1) !== 'ok' : fitOf(line, record.grams, record.fish ?? fishPerWeighing(line)).fit === 'bad';
      return bad ? [line.customer] : [];
    });
  const editText = (done: string, names: string[]): string => (names.length === 0 ? `✓ ${done}` : `⚠ ${done} · ${names.join(', ')}: 요구와 안 맞아요`);

  // 무게를 눌렀을 때: 첫 번째면 고르고, 같은 것이면 취소, 다른 고객의 무게면 서로 바꾼다. 같은 고객 안에서는 고른 것만 바뀐다.
  const selectRecord = (id: string) => {
    const first = records.find((r) => r.id === swapId);
    const second = records.find((r) => r.id === id);
    if (!first || !second || first.itemId === second.itemId) {
      setSwapId(swapId === id ? null : id);
      return;
    }
    setSwapId(null);
    const next = swapRecords(records, first.id, second.id);
    applyEdit([first.id, second.id], next, editText('무게를 서로 바꿨어요', misfits(next, [first.id, second.id])), () => swapWeighings(first.id, second.id));
  };

  const confirmMove = (record: WeighRecord, itemId: string) => {
    setMoveId(null);
    setSwapId(null);
    keepCustomer();
    const line = openAll.find((l) => l.itemId === itemId);
    if (!line) return;
    const next = moveRecord(records, record.id, line);
    const boxNo = boxNoOf(line, records) ?? 0;
    applyEdit([record.id], next, editText(`${line.customer} 고객으로 옮겼어요`, misfits(next, [record.id])), () => moveWeighing(record.id, itemId, boxNo));
  };
  const recordActions: RecordActions = { selectedId: swapId, onSelect: selectRecord, onMove: setMoveId, onDelete: setDeleteId };
  const moveItems = (record: WeighRecord) => {
    const mi = record.pieces === null ? openMi.filter((l) => l.itemId !== record.itemId) : []; // 바구니째 잰 것은 마리 수 고객에게 옮길 수 없다
    return [...rankLines(mi, record.grams, records).map((r) => lineItem(r.line, records, r.fit)), ...openKg.filter((l) => l.itemId !== record.itemId).map((l) => gLineItem(l, records))];
  };

  // ───────── 물량 부족 ─────────
  const tileCut = cut.filter((c) => tile?.lines.some((l) => l.itemId === c.line.itemId));
  const shortText = tileCut.length > 0 ? `못 준 고객 ${tileCut.length}곳` : '물량이 모자라요';
  // 줄 수 있는 양을 정하거나(allowed) 주문대로 되돌린다(null). 화면에 먼저 반영하고 서버가 거절하면 원래대로 돌린다.
  const changeShortages = (entries: { itemId: string; allowed: number | null }[], message: string) => {
    if (entries.length === 0) return;
    const before = padDay.shortages;
    const next: Shortages = { ...before };
    for (const e of entries) {
      if (e.allowed === null) delete next[e.itemId];
      else next[e.itemId] = e.allowed;
    }
    shortagesAt.current = new Date().getTime();
    setPadDay((current) => ({ ...current, shortages: next }));
    // 담던 고객이 "못 줌"이 되면 다음 고객부터 다시 고른다.
    setPickId(null);
    setGPickId(null);
    showToast(message, 4000);
    if (!live) return;
    enqueue(async () => {
      const result = await saveShortages(orderDate, entries).catch(() => ({ error: '인터넷이 끊겼어요' }));
      shortagesAt.current = new Date().getTime();
      if (!result.error) return;
      setPadDay((current) => ({ ...current, shortages: before }));
      showToast(`정하지 못해서 원래대로 돌렸어요: ${result.error}`, 8000);
    });
  };
  const decideShortage = (shortages: Shortages) => {
    const shown = shortUnit === 'kg' ? openKg : openMi;
    const entries = shown.flatMap((l): { itemId: string; allowed: number | null }[] =>
      l.itemId in shortages ? [{ itemId: l.itemId, allowed: shortages[l.itemId] }] : l.ordered !== undefined ? [{ itemId: l.itemId, allowed: null }] : [],
    );
    const none = entries.filter((e) => e.allowed === 0).length;
    setShortUnit(null);
    changeShortages(entries, `✓ 정했어요 · 못 줌 ${none}곳 · 줄임 ${entries.filter((e) => e.allowed !== null).length - none}곳`);
  };

  const putFish = (kind: 'good' | 'bad') => {
    if (screen.name === 'gram' && gLine && gMethod) {
      retireLabel();
      setManualG(null);
      fake.put(kind === 'good' ? fakeGramWeightG(gGoalG(gLine), gMethod) : 12); // 안 맞는 쪽은 영점 아래 가벼운 값으로 영점 확인을 시험한다
      return;
    }
    const target = open[0];
    if (!target) {
      showToast('올릴 고객이 없어요');
      return;
    }
    retireLabel();
    setPickId(null);
    setManualG(null);
    fake.put(fakeWeightG(target, kind));
  };

  const reset = () => {
    clearPlacedTimer();
    retireLabel();
    fake.remove();
    setRecords((list) => list.filter((r) => r.id in saveMap)); // 저장한 기록은 서버에 남아 있으므로 지우지 않고, 시험 기록만 지운다
    setManualG(null);
    setPadOpen(false);
    setPickId(null);
    clearGram();
    setScreen({ name: 'pick' });
  };

  const doneView = (t: ProductTile) => (
    <DoneScreen tile={t} records={records} leftovers={tileLeftovers} scaleConnected={scale.connected} cutCount={tileCut.length} onShortage={() => setShortUnit(tileCut[0]?.line.unit ?? 'mi')} recordActions={recordActions} onAllRecords={() => setRecordsOpen(true)} onHome={goHome} onBack={goHome} onHelp={() => setHelpOpen(true)} />
  );
  // 알림 띠 자리: 누를 버튼이 화면 아래에 있으면(저울 대기·끝·담았어요) 머리줄 바로 밑, 아니면 왼쪽 아래.
  const noticePlace = screen.name === 'placed' ? 'top-[112px]' : screen.name === 'done' || (screen.name === 'wait' && phase === 'idle') ? 'top-[82px]' : 'bottom-6';
  let view;
  if (closing && screen.name === 'pick') {
    view = (
      <CloseScreen
        day={day}
        tiles={ordered.filter((t) => t.lines.length > 0)}
        records={records}
        leftovers={leftovers}
        cut={cut}
        failedCount={failedCount}
        unprintedCount={recoverable.length}
        scaleConnected={scale.connected}
        onOpen={openTile}
        onMove={(record) => {
          const target = tiles.find((t) => t.name === record.product);
          if (!target || openLines(target, records).length === 0) {
            showToast(`${record.product}에 덜 담은 고객이 없어서 옮길 곳이 없어요`, 5000);
            return;
          }
          openTile(target);
          setMoveId(record.id);
        }}
        onDelete={setDeleteId}
        onPrint={() => recoverable.forEach((j) => printer.enqueue(j))}
        onRetry={retryFailed}
        onBack={() => setClosing(false)}
        onHelp={() => setHelpOpen(true)}
      />
    );
  } else if (screen.name === 'pick' || !tile) {
    view = (
      <>
        <PadTop
          title={`${Number(orderDate.slice(5, 7))}월 ${Number(orderDate.slice(8, 10))}일`}
          back={exitHref ? { label: '나가기', onClick: leave, iconOnly: true } : undefined}
          scaleConnected={scale.connected}
          onHelp={() => setHelpOpen(true)}
          extra={
            <>
              <PagerButtons ordered={ordered} records={records} page={page} onPage={setPage} />
              <button type="button" onClick={() => setClosing(true)} className={`flex h-[52px] flex-none items-center gap-2 whitespace-nowrap rounded-xl border-2 px-4 pb-[.12em] text-[24px] font-bold leading-none ${leftovers.length > 0 ? 'border-[#fecaca] bg-[#991b1b]' : 'border-white/55'} text-white`}>
                오늘 마감{leftovers.length > 0 && ` · 남은 것 ${leftovers.length}`}
              </button>
            </>
          }
        />
        <ProductPick ordered={ordered} records={records} page={page} undecided={undecided} onOpen={openTile} />
      </>
    );
  } else if (screen.name === 'done') {
    view = doneView(tile);
  } else if (screen.name === 'gram') {
    view =
      gLine ? (
        <GramScreen
          tile={tile}
          line={gLine}
          method={gMethod ?? 'piece'}
          records={records}
          leftovers={tileLeftovers}
          phase={phase}
          weightG={weightG}
          manual={manual}
          count={basketCount}
          scaleConnected={scale.connected}
          zeroCheck={zeroCheck}
          others={[...openKg.filter((l) => l.itemId !== gLine.itemId), ...openMi]}
          finished={tile.lines.filter((l) => isLineDone(l, records))}
          canUndo={lastGId !== null && records.some((r) => r.id === lastGId)}
          onSave={() => {
            if (phase === 'rec') saveG(weightG);
          }}
          onFinish={() => askFinish(gLine)}
          onManual={() => setPadOpen(true)}
          onCancelManual={() => {
            retireLabel();
            setManualG(null);
          }}
          onCount={() => setCountOpen(true)}
          onPickLine={pickCustomer}
          onUndo={undoG}
          onAllRecords={() => setRecordsOpen(true)}
          shortText={shortText}
          onShortage={() => setShortUnit('kg')}
          onMethod={chooseMethod}
          onBack={goHome}
          onHelp={() => setHelpOpen(true)}
        />
      ) : (
        doneView(tile)
      );
  } else if (screen.name === 'placed') {
    const record = records.find((r) => r.id === screen.recordId);
    const line = record ? lines.find((l) => l.itemId === record.itemId) : undefined;
    view = record && line ? <PlacedScreen tile={tile} line={line} record={record} saveState={(saveMap[record.id] ?? 'practice') as SaveState} labelLine={labelLineOf(record.id)} undoSeconds={undoSeconds} onUndo={undo} /> : null;
  } else if (phase === 'idle') {
    view = (
      <WaitScreen
        tile={tile}
        records={records}
        leftovers={tileLeftovers}
        scaleConnected={scale.connected}
        weightG={scale.weightG}
        zeroCheck={scale.connected && scale.weightG > 0 && scale.weightG < ZERO_CHECK_G}
        onManual={() => setPadOpen(true)}
        onGram={() => pickCustomer(openKg[0].itemId)}
        shortText={shortText}
        onShortage={() => setShortUnit('mi')}
        recordActions={recordActions}
        onAllRecords={() => setRecordsOpen(true)}
        onBack={goHome}
        onHelp={() => setHelpOpen(true)}
      />
    );
  } else {
    view = (
      <WeighScreen
        tile={tile}
        records={records}
        phase={phase}
        weightG={weightG}
        manual={manual}
        ranked={ranked}
        chosen={phase === 'rec' ? chosen : null}
        finished={tile.lines.filter((l) => isLineDone(l, records))}
        scaleConnected={scale.connected}
        gramLines={openKg}
        onPick={pickCustomer}
        onConfirm={confirm}
        onManual={() => setPadOpen(true)}
        onCancelManual={() => {
          retireLabel();
          setManualG(null);
          setPickId(null);
        }}
        onBack={goHome}
        onHelp={() => setHelpOpen(true)}
      />
    );
  }

  return (
    <PadSettingsContext.Provider value={failedCount > 0 ? null : settingsHref}>
      <PadModeContext.Provider value={live ? (fakeOn ? '가짜 저울 시험 중' : null) : MODE_LABEL[mode]}>
      <PadStage>
        {view}
        {failedCount > 0 && (
          <div className="absolute bottom-6 right-6 z-30 flex items-center gap-4 rounded-2xl bg-[#991b1b] py-3 pl-6 pr-3 text-[26px] font-bold text-white">
            <span>저장 안 됨 {failedCount}건</span>
            <button type="button" onClick={retryFailed} className="flex h-[56px] items-center rounded-xl bg-white px-6 text-[26px] font-black leading-none text-[#991b1b]">
              다시 저장
            </button>
          </div>
        )}
        <div className={`absolute left-6 z-30 flex max-w-[800px] flex-col items-start gap-3 ${noticePlace}`}>
          {toast && <div className="rounded-2xl bg-slate-900/90 px-6 py-4 text-[26px] font-bold text-white">{toast}</div>}
          {live && (offline || liveStatus === 'down') && <div className="rounded-2xl bg-[#92400e] px-6 py-4 text-[24px] font-bold text-white">주문 목록과 연결이 끊겼어요 · 저절로 다시 확인해요</div>}
          {changes.length > 0 && (
            <Notice tone="amber" button="확인했어요" onClick={() => setChanges((list) => list.slice(1))}>
              {changes[0].text}
              {changes.length > 1 && ` (외 ${changes.length - 1}건)`}
            </Notice>
          )}
          {toPull.length > 0 && !(closing && screen.name === 'pick') && (
            <Notice tone="red" button="꺼냈어요" onClick={() => setPulled((set) => new Set([...set, ...pullNow.map((r) => r.id)]))}>
              {toPull[0].customer} {toPull[0].product} 주문이 빠졌어요 · {pullNow.map((r) => recordText(r)).join(', ')} 꺼내 주세요
              {toPull.length > pullNow.length && ` (외 ${toPull.length - pullNow.length}건)`}
            </Notice>
          )}
          {recoverable.length > 0 && (
            <div className="flex items-center gap-3 rounded-2xl bg-[#1e3a8a] py-3 pl-6 pr-3 text-[26px] font-bold text-white">
              <span>라벨 {recoverable.length}장이 안 뽑혔어요</span>
              <button type="button" onClick={() => recoverable.forEach((j) => printer.enqueue(j))} className="flex h-[56px] flex-none items-center rounded-xl bg-white px-6 text-[26px] font-black leading-none text-[#1e3a8a]">
                뽑기
              </button>
              <button type="button" onClick={() => setSkipRecovery(true)} className="flex h-[56px] flex-none items-center rounded-xl border-2 border-white/60 px-5 text-[24px] font-bold leading-none">
                그만두기
              </button>
            </div>
          )}
          {printerProblem && (
            <div className={`flex flex-col items-start gap-1 rounded-2xl py-3 pl-6 pr-3 text-[26px] font-bold text-white ${snap.status === 'ready' ? 'bg-[#991b1b]' : 'bg-[#92400e]'}`}>
              <div className="flex items-center gap-4">
                <span>
                  {snap.status === 'ready' ? '라벨을 보내지 못했어요' : printerWord}
                  {snap.status !== 'ready' && snap.queue.length > 0 && ` · 라벨 ${snap.queue.length}장 대기`}
                </span>
                {snap.status === 'ready' ? (
                  <button type="button" onClick={() => printer.retry()} className="flex h-[56px] flex-none items-center rounded-xl bg-white px-6 text-[26px] font-black leading-none text-[#991b1b]">
                    다시 보내기
                  </button>
                ) : snap.status !== 'connecting' && snap.status !== 'unsupported' ? (
                  <button type="button" onClick={() => void printer.connect()} className="flex h-[56px] flex-none items-center rounded-xl bg-white px-6 text-[26px] font-black leading-none text-[#92400e]">
                    {snap.deviceName ? '다시 연결' : '프린터 연결'}
                  </button>
                ) : null}
              </div>
              {snap.message && <div className="pr-3 text-[20px] font-medium text-white/85">{snap.message}</div>}
            </div>
          )}
        </div>
        {padOpen && tile && (screen.name === 'wait' || screen.name === 'gram') && <WeightPad productName={tile.name} onConfirm={enterManual} onClose={() => setPadOpen(false)} />}
        {countOpen && tile && screen.name === 'gram' && (
          <NumberPad
            title="마리 수를 적어 주세요"
            hint={`${tile.name} · 이 바구니에 담은 생선이 몇 마리인지 세어서 적어요.`}
            unit="마리"
            initial={basketCount}
            maxDigits={String(MAX_PIECES).length}
            onConfirm={(count) => {
              setBasketCount(count);
              setCountOpen(false);
            }}
            onClose={() => setCountOpen(false)}
          />
        )}
        {tile && shortUnit && (
          <ShortageSheet
            productName={tile.name}
            unit={shortUnit}
            lines={shortUnit === 'kg' ? openKg : openMi}
            records={records}
            cut={tileCut}
            onSave={decideShortage}
            onRestore={(itemId) => changeShortages([{ itemId, allowed: null }], '✓ 주문대로 되돌렸어요')}
            onClose={() => setShortUnit(null)}
          />
        )}
        {tile && screen.name === 'gram' && gMethod === null && <MethodSheet productName={tile.name} onChoose={chooseMethod} onClose={goHome} />}
        {finishAsk && gLine && gLine.itemId === finishAsk && (
          <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/55">
            <div className="flex w-[860px] flex-col gap-6 rounded-[28px] bg-white p-8">
              <div className="text-[38px] font-black leading-tight text-[#003057]">주문과 달라요. 그래도 끝낼까요?</div>
              <div className="break-keep text-[28px] leading-snug text-slate-700">
                {gLine.customer} · 주문 {fmt(gGoalG(gLine))}g, 담은 무게 {fmt(gTotalG(records, gLine.itemId))}g
                <br />
                {gTotalG(records, gLine.itemId) < gGoalG(gLine) ? '주문보다 적게 담았어요.' : '주문보다 많이 담았어요.'}
              </div>
              <div className="flex gap-4">
                <button type="button" onClick={() => setFinishAsk(null)} className="flex h-[88px] flex-1 items-center justify-center rounded-3xl border-[3px] border-slate-400 bg-white pb-[.12em] text-[34px] font-bold leading-none text-slate-700">
                  더 담을게요
                </button>
                <button type="button" onClick={() => closeLine(gLine.itemId)} className="flex h-[88px] flex-1 items-center justify-center rounded-3xl bg-[#003057] pb-[.12em] text-[34px] font-black leading-none text-white">
                  끝낼게요
                </button>
              </div>
            </div>
          </div>
        )}
        {recordsOpen && tile && <RecordsSheet tile={tile} records={records} leftovers={tileLeftovers} actions={recordActions} onClose={() => setRecordsOpen(false)} />}
        {moving && <MoveDialog customer={moving.customer} record={moving} items={moveItems(moving)} onPick={(itemId) => confirmMove(moving, itemId)} onClose={() => setMoveId(null)} />}
        {lost && (
          <div className="absolute inset-0 z-[60] flex items-center justify-center bg-black/55">
            <div className="flex w-[900px] flex-col gap-6 rounded-[28px] bg-white p-8">
              <div className="break-keep text-[40px] font-black leading-tight text-[#991b1b]">{names.get(aim ?? '') ?? '담던 고객'} 주문이 빠졌어요</div>
              <div className="break-keep text-[28px] leading-snug text-slate-700">
                취소됐거나, 다른 기기에서 끝냈거나, 중량 측정을 끈 상품이에요. 저울의 생선은 아직 담지 않았어요.
                {open.length > 0 && (
                  <>
                    <br />
                    다음 고객은 <b className="text-[#003057]">{(screen.name === 'gram' ? open[0] : ranked[0]?.line ?? open[0]).customer}</b>이에요.
                  </>
                )}
              </div>
              <button type="button" onClick={leaveLost} className="flex h-[88px] items-center justify-center rounded-3xl bg-[#003057] pb-[.12em] text-[34px] font-black leading-none text-white">
                알겠어요
              </button>
            </div>
          </div>
        )}
        {deleting && <DeleteDialog customer={deleting.customer} leftover={leftovers.includes(deleting)} record={deleting} onConfirm={() => confirmDelete(deleting)} onClose={() => setDeleteId(null)} />}
        {helpOpen && <HelpSheet onClose={() => setHelpOpen(false)} />}
      </PadStage>
      </PadModeContext.Provider>
      {showTools && (
        <PadTools
          realScale={realOn}
          fakeOn={fakeOn}
          hasTile={!!tile && (screen.name === 'wait' || screen.name === 'gram')}
          undoSeconds={undoSeconds}
          onUndoSeconds={setUndoSeconds}
          onPut={putFish}
          onZero={() => fake.put(12)}
          onTakeOff={takeOff}
          onToggleScale={() => fake.setConnected(!fake.connected)}
          onReset={reset}
        />
      )}
    </PadSettingsContext.Provider>
  );
}
