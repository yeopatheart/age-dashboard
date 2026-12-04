-- 박스 재고(결정: docs/decisions/2026-12-05-box-stock-revision.md, 요구사항: docs/prd/box-stock.md).
-- 1) boxes.bundle_size: 박스 종류별 묶음당 장수(발주는 묶음 단위). 비어 있으면(null) 발주 글을 만들지 않고 입력하라고 안내한다.
-- 2) box_stock_events: 전수조사·재조사(count), 발주(order), 입고(receipt), 정정(void)을 사건으로 쌓는다.
--    현재 재고는 저장하지 않고 사건과 박스 할당 제출 수(packing_boxes)에서 매번 계산한다. 수정·삭제 정책이 없다(추가만): 잘못 넣은 값은 무효(void) 사건으로 정정하고 이력이 남는다.
--    count: quantity = 센 장수, today_deducted = 센 시점에 그날 박스 할당 제출분이 이미 재고에서 빠져 있었는지(아침에 세면 false).
--    order·receipt: bundles 묶음, bundle_size 장/묶음(그 시점 값을 복사), quantity = bundles × bundle_size 장. receipt는 target_id로 발주와 연결할 수 있다.
--    void: target_id가 가리키는 사건을 무효로 한다.
--    박스 종류가 지워져도 이력이 남도록 이름을 복사해 두고 FK는 set null이다.
-- 여러 번 실행해도 같은 결과다. 적용 순서: 이 SQL을 먼저 적용한 뒤 코드를 배포한다(없으면 박스 재고 화면이 마이그레이션 안내를 보여 주고 다른 기능은 그대로 쓴다).

alter table public.boxes add column if not exists bundle_size integer check (bundle_size is null or bundle_size > 0);

create table if not exists public.box_stock_events (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('count', 'order', 'receipt', 'void')),
  box_id uuid references public.boxes(id) on delete set null,
  box_name text not null,
  event_date date not null,
  quantity integer,
  today_deducted boolean,
  bundles integer check (bundles is null or bundles > 0),
  bundle_size integer check (bundle_size is null or bundle_size > 0),
  target_id uuid references public.box_stock_events(id) on delete set null,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  constraint box_stock_count_shape check (kind <> 'count' or (quantity is not null and quantity >= 0 and today_deducted is not null)),
  constraint box_stock_trade_shape check (kind not in ('order', 'receipt') or (bundles is not null and bundle_size is not null and quantity is not null and quantity > 0)),
  constraint box_stock_void_shape check (kind <> 'void' or target_id is not null)
);

create index if not exists box_stock_events_box_idx on public.box_stock_events (box_id, created_at desc);
create index if not exists box_stock_events_date_idx on public.box_stock_events (event_date);

alter table public.box_stock_events enable row level security;

drop policy if exists "box_stock_events select" on public.box_stock_events;
drop policy if exists "box_stock_events insert" on public.box_stock_events;
create policy "box_stock_events select" on public.box_stock_events for select using ((select public.has_perm('stock:view')));
create policy "box_stock_events insert" on public.box_stock_events for insert with check (
  created_by = (select auth.uid()) and (select public.has_perm('stock:edit'))
);

-- 되돌리기(필요할 때만):
-- drop table public.box_stock_events;
-- alter table public.boxes drop column bundle_size;
