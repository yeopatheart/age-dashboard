-- 계량대 패드: 물량 부족과 잰 마리 수 (결정: docs/decisions/2026-12-23-weighing-shortage-close.md).
--   weighings.fish_count: 마리 수 주문을 잴 때 그 무게에 든 마리 수. 끝난 주문의 수량이 나중에 늘면 늘어난 만큼만 다시 잰다.
--     비어 있으면(이 SQL 전의 기록, 무게 주문) 주문 수량을 박스 수로 나눈 값으로 본다.
--   weigh_shortages: 물량이 모자라 주문보다 적게(또는 못) 주기로 한 고객 줄. 계량 화면에만 쓰고 order_items와 정산은 바꾸지 않는다.
--     allowed: 줄 수 있는 양. 마리 수 주문은 마리, 무게 주문은 g. 0이면 못 줌. 되돌리면 줄을 지운다.
-- 여러 번 실행해도 같은 결과다. 적용 순서: 이 SQL을 먼저 적용한 뒤 코드를 배포한다(없으면 계량 화면이 "DB 업데이트 필요" 안내로 열린다).

alter table public.weighings add column if not exists fish_count numeric check (fish_count > 0);

create table if not exists public.weigh_shortages (
  order_item_id uuid primary key references public.order_items(id) on delete cascade,
  order_date date not null,
  allowed integer not null check (allowed >= 0),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid()
);
create index if not exists weigh_shortages_date_idx on public.weigh_shortages (order_date);

alter table public.weigh_shortages enable row level security;

drop policy if exists "weigh_shortages select" on public.weigh_shortages;
drop policy if exists "weigh_shortages insert" on public.weigh_shortages;
drop policy if exists "weigh_shortages update" on public.weigh_shortages;
drop policy if exists "weigh_shortages delete" on public.weigh_shortages;
create policy "weigh_shortages select" on public.weigh_shortages for select using ((select public.has_perm('weighing:view')));
create policy "weigh_shortages insert" on public.weigh_shortages for insert with check ((select public.has_perm('weighing:view')));
create policy "weigh_shortages update" on public.weigh_shortages for update
  using ((select public.has_perm('weighing:view')))
  with check ((select public.has_perm('weighing:view')));
create policy "weigh_shortages delete" on public.weigh_shortages for delete using ((select public.has_perm('weighing:view')));

-- 되돌리기(필요할 때만):
-- drop table public.weigh_shortages;
-- alter table public.weighings drop column fish_count;
