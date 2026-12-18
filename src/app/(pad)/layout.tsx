// 계량대 패드 전용 화면 묶음: 사이드바·상단 바가 없는 전체 화면이다(주문 관리 화면은 (dashboard) 묶음).
// 로그인 확인은 src/proxy.ts, 메뉴 권한은 각 page.tsx의 requireMenu가 한다.
// 라벨 프린터 연결은 이 묶음 맨 바깥에서 들고 있어서 화면을 오가도 끊기지 않는다.
import { PrinterProvider } from './weighing/printer-context';

export default function PadLayout({ children }: { children: React.ReactNode }) {
  return (
    <PrinterProvider>
      <div className="min-h-dvh bg-slate-50">{children}</div>
    </PrinterProvider>
  );
}
