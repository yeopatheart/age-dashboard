-- 계량대 패드 g 주문(무게로 받은 주문) 지원 (결정: docs/decisions/2026-12-19-weighing-pad-g-orders.md).
--   weighings.pieces: 바구니째 재는 상품의 마리 수. 한 마리씩 재는 상품과 미 단위 주문은 비어 있다(건수가 곧 마리 수).
--   weighings.closes_line: 이 기록으로 그 고객 줄을 끝냈다(g 주문은 담은 무게가 주문과 같아도 사람이 "끝났어요"를 눌러야 끝난다).
--   weigh_methods: 상품마다 재는 방식(한 마리씩 piece · 바구니째 basket). 계량대 전용 계정이 직접 고치므로 weighing 권한으로 쓴다(app_settings는 설정 권한이 필요해 쓸 수 없다).
-- 여러 번 실행해도 같은 결과다. 적용 순서: 이 SQL을 먼저 적용한 뒤 코드를 배포한다(없으면 계량 화면이 "DB 업데이트 필요" 안내로 열린다).

alter table public.weighings add column if not exists pieces integer check (pieces between 1 and 999);
alter table public.weighings add column if not exists closes_line boolean not null default false;

create table if not exists public.weigh_methods (
  product_name text primary key,
  method text not null check (method in ('piece', 'basket')),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid()
);

alter table public.weigh_methods enable row level security;

drop policy if exists "weigh_methods select" on public.weigh_methods;
drop policy if exists "weigh_methods insert" on public.weigh_methods;
drop policy if exists "weigh_methods update" on public.weigh_methods;
create policy "weigh_methods select" on public.weigh_methods for select using ((select public.has_perm('weighing:view')));
create policy "weigh_methods insert" on public.weigh_methods for insert with check ((select public.has_perm('weighing:view')));
create policy "weigh_methods update" on public.weigh_methods for update
  using ((select public.has_perm('weighing:view')))
  with check ((select public.has_perm('weighing:view')));

-- 되돌리기(필요할 때만):
-- drop table public.weigh_methods;
-- alter table public.weighings drop column pieces, drop column closes_line;
