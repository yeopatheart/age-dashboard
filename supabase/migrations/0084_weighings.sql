-- 계량대 패드의 무게 기록(결정: docs/decisions/2026-12-18-weighing-pad-save.md).
-- 생선을 저울에 올려 담은 한 번이 한 줄이다. 기존 order_items.measured_weight_kg(박스 할당·포장 기록이 쓰는 값)는 건드리지 않는다.
--   id: 패드 화면이 만든 uuid. 같은 저장을 다시 보내도(재시도) 한 줄만 쌓인다.
--   order_item_id·daily_business_id: 주문 줄이 나중에 지워져도 기록은 남도록 set null. 상품·고객 이름은 그때 값을 복사해 둔다.
--   manual: 저울 값이 아니라 사람이 손으로 넣은 무게.
--   voided_at: 되돌리기·삭제한 시각(지우지 않고 표시만 한다. 수정·삭제 정책은 없다).
--   label_printed_at: 라벨이 프린터로 나간 시각(다음 PR이 쓴다. 비어 있으면 안 뽑힌 것).
-- 여러 번 실행해도 같은 결과다. 적용 순서: 이 SQL을 먼저 적용한 뒤 코드를 배포한다(없으면 계량 화면이 "저장 안 됨" 안내로 연습 모드가 된다).

create table if not exists public.weighings (
  id uuid primary key,
  order_date date not null,
  order_item_id uuid references public.order_items(id) on delete set null,
  daily_business_id uuid references public.daily_businesses(id) on delete set null,
  product_name text not null,
  customer_name text not null,
  grams integer not null check (grams between 1 and 99999),
  box_no integer not null default 0 check (box_no >= 0),
  manual boolean not null default false,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  voided_at timestamptz,
  label_printed_at timestamptz
);

create index if not exists weighings_date_idx on public.weighings (order_date, created_at);
create index if not exists weighings_item_idx on public.weighings (order_item_id);

alter table public.weighings enable row level security;

drop policy if exists "weighings select" on public.weighings;
drop policy if exists "weighings insert" on public.weighings;
drop policy if exists "weighings update" on public.weighings;
create policy "weighings select" on public.weighings for select using ((select public.has_perm('weighing:view')));
create policy "weighings insert" on public.weighings for insert with check (
  created_by = (select auth.uid()) and (select public.has_perm('weighing:view'))
);
-- 되돌리기(voided_at)와 라벨 출력 표시(label_printed_at)만 서버 동작이 바꾼다. 삭제 정책은 두지 않는다.
create policy "weighings update" on public.weighings for update
  using ((select public.has_perm('weighing:view')))
  with check ((select public.has_perm('weighing:view')));

-- 되돌리기(필요할 때만):
-- drop table public.weighings;
