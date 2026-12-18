'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { fakeWeightG } from '@/lib/weighing/fake-weight';
import { useFakeScale, ZERO_CHECK_G } from '@/lib/weighing/fake-scale';
import { groupTiles, orderTiles, type ProductTile, type WeighLine } from '@/lib/weighing/lines';
import { boxNoOf, isLineDone, isTileDone, openLines, rankLines, savesOf, type WeighRecord } from '@/lib/weighing/session';
import { PadStage } from './pad-stage';
import { PadTools } from './pad-tools';
import { HelpSheet, PadTop } from './pad-ui';
import { ProductPick } from './product-pick';
import { DoneScreen, PlacedScreen, WaitScreen, WeighScreen } from './weigh-screens';

type Screen = { name: 'pick' } | { name: 'wait'; key: string } | { name: 'placed'; key: string; recordId: number; afterDone: boolean } | { name: 'done'; key: string };

// 계량대 패드 본체. 저장(DB)은 아직 없어서 담은 기록은 이 화면 안에서만 들고 있다(새로고침하면 사라진다).
export function WeighingClient({ lines }: { lines: WeighLine[] }) {
  const scale = useFakeScale();
  const [screen, setScreen] = useState<Screen>({ name: 'pick' });
  const [page, setPage] = useState(0);
  const [records, setRecords] = useState<WeighRecord[]>([]);
  const [pickId, setPickId] = useState<string | null>(null); // 추천 대신 직접 고른 고객
  const [undoSeconds, setUndoSeconds] = useState(10);
  const [helpOpen, setHelpOpen] = useState(false);
  const [toast, setToast] = useState('');
  const nextId = useRef(1);
  const placedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (placedTimer.current) clearTimeout(placedTimer.current);
      if (toastTimer.current) clearTimeout(toastTimer.current);
    },
    [],
  );

  const tiles = useMemo(() => groupTiles(lines), [lines]);
  const ordered = orderTiles(tiles, (t) => isTileDone(t, records));
  const tileOf = (key: string): ProductTile | undefined => tiles.find((t) => t.key === key);

  const showToast = (message: string) => {
    setToast(message);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), 2200);
  };
  const clearPlacedTimer = () => {
    if (placedTimer.current) clearTimeout(placedTimer.current);
    placedTimer.current = null;
  };

  // 현재 화면의 저울·추천 상태
  const tile = screen.name === 'pick' ? undefined : tileOf(screen.key);
  const open = tile ? openLines(tile, records) : [];
  const hasFish = scale.connected && scale.weightG >= ZERO_CHECK_G;
  const phase = !hasFish ? 'idle' : scale.stable ? 'rec' : 'measuring';
  const ranked = hasFish ? rankLines(open, scale.weightG) : [];
  const chosen = ranked.find((r) => r.line.itemId === pickId) ?? ranked[0] ?? null;

  const goHome = () => {
    clearPlacedTimer();
    scale.remove();
    setPickId(null);
    setScreen({ name: 'pick' });
  };

  const openTile = (target: ProductTile) => {
    if (target.unit === 'kg') {
      showToast('g 주문 화면은 다음 업데이트에서 열려요');
      return;
    }
    scale.remove();
    setPickId(null);
    setScreen(isTileDone(target, records) ? { name: 'done', key: target.key } : { name: 'wait', key: target.key });
  };

  const save = (line: WeighLine, grams: number) => {
    if (screen.name !== 'wait') return;
    const saves = savesOf(records, line.itemId);
    const record: WeighRecord = { id: nextId.current++, itemId: line.itemId, grams, boxNo: boxNoOf(line, saves) ?? 0 };
    const nextRecords = [...records, record];
    const afterDone = openLines(tile as ProductTile, nextRecords).length === 0;
    setRecords(nextRecords);
    scale.remove(); // 담고 나면 저울은 비어 있는 것으로 본다(실제 저울에서는 생선을 내릴 때까지 기다린다: PR 5)
    setPickId(null);
    setScreen({ name: 'placed', key: screen.key, recordId: record.id, afterDone });
    clearPlacedTimer();
    const key = screen.key;
    placedTimer.current = setTimeout(() => setScreen(afterDone ? { name: 'done', key } : { name: 'wait', key }), undoSeconds * 1000);
  };

  // 안정된 무게가 있을 때만 담는다. 안정되기 전에 내리면(phase가 measuring) 그냥 취소다.
  const confirm = () => {
    if (phase === 'rec' && chosen) save(chosen.line, scale.weightG);
  };
  const takeOff = () => {
    if (screen.name === 'wait' && phase === 'rec' && chosen) save(chosen.line, scale.weightG);
    else scale.remove();
  };

  const undo = () => {
    if (screen.name !== 'placed') return;
    clearPlacedTimer();
    const record = records.find((r) => r.id === screen.recordId);
    setRecords((list) => list.filter((r) => r.id !== screen.recordId));
    if (record) {
      setPickId(record.itemId);
      scale.put(record.grams); // 되돌리면 그 생선이 다시 저울에 올라간 것처럼 본다
    }
    setScreen({ name: 'wait', key: screen.key });
  };

  const putFish = (kind: 'good' | 'bad') => {
    const target = open[0];
    if (!target) {
      showToast('올릴 고객이 없어요');
      return;
    }
    setPickId(null);
    scale.put(fakeWeightG(target, kind));
  };

  const reset = () => {
    clearPlacedTimer();
    scale.remove();
    setRecords([]);
    setPickId(null);
    setScreen({ name: 'pick' });
  };

  let view;
  if (screen.name === 'pick' || !tile) {
    view = (
      <>
        <PadTop title={null} scaleConnected={scale.connected} onHelp={() => setHelpOpen(true)} />
        <ProductPick ordered={ordered} records={records} page={page} onPage={setPage} onOpen={openTile} />
      </>
    );
  } else if (screen.name === 'done') {
    view = <DoneScreen tile={tile} records={records} scaleConnected={scale.connected} onHome={goHome} onBack={goHome} onHelp={() => setHelpOpen(true)} />;
  } else if (screen.name === 'placed') {
    const record = records.find((r) => r.id === screen.recordId);
    const line = record ? lines.find((l) => l.itemId === record.itemId) : undefined;
    view = record && line ? <PlacedScreen tile={tile} line={line} record={record} undoSeconds={undoSeconds} onUndo={undo} /> : null;
  } else if (phase === 'idle') {
    view = (
      <WaitScreen
        tile={tile}
        records={records}
        scaleConnected={scale.connected}
        weightG={scale.weightG}
        zeroCheck={scale.connected && scale.weightG > 0 && scale.weightG < ZERO_CHECK_G}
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
        weightG={scale.weightG}
        ranked={ranked}
        chosen={phase === 'rec' ? chosen : null}
        finished={tile.lines.filter((l) => isLineDone(l, records))}
        scaleConnected={scale.connected}
        onPick={setPickId}
        onConfirm={confirm}
        onBack={goHome}
        onHelp={() => setHelpOpen(true)}
      />
    );
  }

  return (
    <>
      <PadStage>
        {view}
        {toast && <div className="absolute bottom-6 left-6 z-50 rounded-2xl bg-slate-900/90 px-6 py-4 text-[26px] font-bold text-white">{toast}</div>}
        {helpOpen && <HelpSheet onClose={() => setHelpOpen(false)} />}
      </PadStage>
      <PadTools
        scaleConnected={scale.connected}
        hasTile={!!tile && screen.name === 'wait'}
        undoSeconds={undoSeconds}
        onUndoSeconds={setUndoSeconds}
        onPut={putFish}
        onZero={() => scale.put(12)}
        onTakeOff={takeOff}
        onToggleScale={() => scale.setConnected(!scale.connected)}
        onReset={reset}
      />
    </>
  );
}
