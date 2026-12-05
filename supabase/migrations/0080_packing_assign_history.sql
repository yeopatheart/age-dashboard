-- 박스 할당 이력. 박스 할당을 제출하거나 업체의 박스 기록을 삭제할 때마다 그 순간의 구성 전체(박스 종류, 박스별 상품·수량, 합포장 묶음)를 한 줄로 쌓는다.
-- 제출할 때마다 packing_records를 지우고 다시 만들어서 이전 구성이 사라지기 때문에, 누가 언제 어떻게 바꿨는지 되짚어 볼 수 있게 따로 남긴다.
-- 업체 카드(daily_businesses)가 지워지면 이력도 함께 지운다(업체 단위로만 보여 주는 기록이라 카드 없이는 쓸 곳이 없다).
-- 수정·삭제 정책은 없다(추가만 가능). 3일(달력 기준)이 지난 줄은 새 줄을 쌓을 때 purge_packing_assign_history()로 함께 지운다(pg_cron을 쓰지 않는다, 0073과 같은 방식).
-- 여러 번 실행해도 같은 결과다. 적용 순서: 이 SQL을 먼저 적용한 뒤 코드를 배포한다(없으면 이력만 안 쌓이고 제출은 그대로 된다. 이력 칸은 마이그레이션 안내를 보여 준다).

create table if not exists public.packing_assign_history (
  id uuid primary key default gen_random_uuid(),
  daily_business_id uuid not null references public.daily_businesses(id) on delete cascade,
  order_date date not null,
  business_name text not null,
  event text not null check (event in ('submit', 'delete')),
  actor uuid default auth.uid(),
  created_at timestamptz not null default now(),
  box_count integer not null check (box_count >= 0),
  -- { boxes: [{ name, dims, isMulbong, items: [{ productName, unit, quantity }] }], mergeGroups: [[1,2]], itemsVerified }
  snapshot jsonb not null
);

create index if not exists packing_assign_history_daily_idx on public.packing_assign_history (daily_business_id, created_at desc);
create index if not exists packing_assign_history_created_idx on public.packing_assign_history (created_at);

alter table public.packing_assign_history enable row level security;

drop policy if exists "packing_assign_history select" on public.packing_assign_history;
drop policy if exists "packing_assign_history insert" on public.packing_assign_history;
create policy "packing_assign_history select" on public.packing_assign_history for select using ((select public.has_perm('packing:view')));
create policy "packing_assign_history insert" on public.packing_assign_history for insert with check (
  actor = (select auth.uid()) and ((select public.has_perm('packing:submit')) or (select public.has_perm('packing:delete')))
);

create or replace function public.purge_packing_assign_history()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  delete from public.packing_assign_history where created_at < now() - interval '3 days';
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke all on function public.purge_packing_assign_history() from public, anon;
grant execute on function public.purge_packing_assign_history() to authenticated;

-- 되돌리기(필요할 때만):
-- drop function public.purge_packing_assign_history();
-- drop table public.packing_assign_history;
