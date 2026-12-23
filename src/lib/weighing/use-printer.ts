'use client';

// 라벨 프린터 연결을 쓰는 훅. 연결과 대기열은 화면(React) 바깥에 하나만 두어서, 계량 메뉴를 나갔다 와도 끊기지 않는다.
// 새로고침하거나 창을 닫으면 브라우저가 블루투스 연결을 끊으므로 다시 눌러 연결해야 한다.
import { useSyncExternalStore } from 'react';
import { PrinterController, SERVER_SNAPSHOT, type PrinterSnapshot } from './printer';

const printer = new PrinterController();

export function usePrinter(): { printer: PrinterController; snap: PrinterSnapshot } {
  // 서버에서 그린 화면과 첫 화면이 같도록 서버용 값으로 시작한다.
  const snap = useSyncExternalStore(printer.subscribe, printer.getSnapshot, () => SERVER_SNAPSHOT);
  return { printer, snap };
}
