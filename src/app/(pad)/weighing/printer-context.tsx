'use client';

import { createContext, useContext, useState, useSyncExternalStore, type ReactNode } from 'react';
import { PrinterController, SERVER_SNAPSHOT, type PrinterSnapshot } from '@/lib/weighing/printer';

// 프린터 연결을 패드 화면 묶음 맨 바깥(layout)에서 들고 있다: 상품 화면을 오가도 연결과 대기열이 유지된다.
const PrinterContext = createContext<PrinterController | null>(null);

export function PrinterProvider({ children }: { children: ReactNode }) {
  const [controller] = useState(() => new PrinterController());
  return <PrinterContext.Provider value={controller}>{children}</PrinterContext.Provider>;
}

export function usePrinter(): { printer: PrinterController; snap: PrinterSnapshot } {
  const printer = useContext(PrinterContext);
  if (!printer) throw new Error('PrinterProvider 안에서만 쓸 수 있어요');
  // 서버에서 그린 화면과 첫 화면이 같도록 서버용 값으로 시작한다.
  const snap = useSyncExternalStore(printer.subscribe, printer.getSnapshot, () => SERVER_SNAPSHOT);
  return { printer, snap };
}
