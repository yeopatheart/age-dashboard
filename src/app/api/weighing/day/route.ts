// 계량 화면이 주문·기록을 다시 받는 곳. 화면 새로고침(router.refresh)을 쓰지 않는 까닭: 인터넷이 끊긴 순간에 실패하면
// Next.js가 페이지 전체를 다시 열어, 저장 안 된 기록과 프린터 연결이 사라진다. 여기서는 실패해도 화면이 그대로 남는다.
import { NextResponse } from 'next/server';
import { can, getAccess } from '@/lib/permissions/access';
import { createClient } from '@/lib/supabase/server';
import { loadPadDay } from '@/lib/weighing/load-day';

export async function GET(request: Request) {
  if (!can(await getAccess(), 'weighing:view')) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  const date = new URL(request.url).searchParams.get('date') ?? '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NextResponse.json({ error: 'bad date' }, { status: 400 });
  try {
    return NextResponse.json(await loadPadDay(await createClient(), date), { headers: { 'cache-control': 'no-store' } });
  } catch (e) {
    console.error('[weighing] day load failed', e);
    return NextResponse.json({ error: 'load failed' }, { status: 500 });
  }
}
