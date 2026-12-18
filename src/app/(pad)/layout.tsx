// 계량대 패드 전용 화면 묶음: 사이드바·상단 바가 없는 전체 화면이다(주문 관리 화면은 (dashboard) 묶음).
// 로그인 확인은 src/proxy.ts, 메뉴 권한은 각 page.tsx의 requireMenu가 한다.
export default function PadLayout({ children }: { children: React.ReactNode }) {
  return <div className="min-h-dvh bg-slate-50">{children}</div>;
}
