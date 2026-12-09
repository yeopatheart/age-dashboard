-- 정산 매입 장부(결정: docs/decisions/2026-12-09-settlement-purchase-ledger.md).
-- 매입을 판매 줄에서 떼어 "한 줄 = 한 번의 매입"인 장부로 옮긴다: 날짜·품목·매입처·수량·단가·금액.
-- 같은 품목을 여러 매입처에서 다른 가격에 사도 줄만 늘리면 되고, 판매 줄과는 연결하지 않는다(수익은 출고일 × 품목 단위로 판매 합계 − 매입 합계).
-- 1) settlement_purchase_entries 테이블 + 권한(정산 보기/편집).
-- 2) 지금까지 판매 줄·품목 단가표에 입력한 매입(줄의 매입처·단가·매입가, 단가표의 기본 매입처·매입 단가)을 (출고일, 품목, 매입처, 단가)별로 묶어 장부로 복사한다.
--    계산은 코드의 resolveLine과 같다: 매입처 = 줄 ?? 단가표, 단가 = 줄 ?? 단가표, 금액 = 줄의 매입가 ?? 단가 × 수량, 수량 = 정산에서 고친 수량 ?? (주문 − 미출고).
--    취소 줄·수량 0 이하 줄·금액을 알 수 없는 줄은 복사하지 않는다. 장부가 비어 있을 때만 복사한다(다시 실행해도 중복되지 않는다).
-- 3) rename_purchase_product가 장부의 품목명도 함께 바꾼다.
-- 옛 열(settlement_sales.supplier_id·purchase_unit_price·purchase_price, settlement_prices.supplier_id·purchase_unit_price)은 코드가 더 읽지 않는다. 지우기는 별도 마이그레이션이다.
-- 적용 순서: 이 SQL을 먼저 적용한 뒤 코드를 배포한다(없으면 정산 화면의 매입 장부 구역만 마이그레이션 안내를 보여 주고 나머지는 그대로 쓴다).

create table if not exists public.settlement_purchase_entries (
  id uuid primary key default gen_random_uuid(),
  order_date date not null,
  product_name text not null check (char_length(product_name) between 1 and 100),
  supplier_id uuid references public.suppliers(id) on delete set null,
  quantity numeric(12, 2) not null check (quantity > 0 and quantity <= 100000),
  unit_price bigint check (unit_price is null or unit_price >= 0),
  amount bigint check (amount is null or amount >= 0), -- 직접 적은 매입 금액(원). null이면 단가 × 수량(단가도 없으면 금액을 아직 모름)
  memo text check (memo is null or char_length(memo) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists settlement_purchase_entries_date_idx on public.settlement_purchase_entries (order_date);

drop trigger if exists settlement_purchase_entries_set_updated_at on public.settlement_purchase_entries;
create trigger settlement_purchase_entries_set_updated_at before update on public.settlement_purchase_entries
  for each row execute function public.set_updated_at();

alter table public.settlement_purchase_entries enable row level security;

drop policy if exists "settlement_purchase_entries select" on public.settlement_purchase_entries;
drop policy if exists "settlement_purchase_entries insert" on public.settlement_purchase_entries;
drop policy if exists "settlement_purchase_entries update" on public.settlement_purchase_entries;
drop policy if exists "settlement_purchase_entries delete" on public.settlement_purchase_entries;
create policy "settlement_purchase_entries select" on public.settlement_purchase_entries for select using ((select public.has_perm('settlement:view')));
create policy "settlement_purchase_entries insert" on public.settlement_purchase_entries for insert with check ((select public.has_perm('settlement:edit')));
create policy "settlement_purchase_entries update" on public.settlement_purchase_entries for update using ((select public.has_perm('settlement:edit'))) with check ((select public.has_perm('settlement:edit')));
create policy "settlement_purchase_entries delete" on public.settlement_purchase_entries for delete using ((select public.has_perm('settlement:edit')));

-- 기존 매입 복사(장부가 비어 있을 때만)
insert into public.settlement_purchase_entries (order_date, product_name, supplier_id, quantity, unit_price, amount)
select order_date, product_name, supplier_id, round(sum(quantity), 2), unit_price,
  -- 금액이 "단가 × 수량" 그대로이면 null(자동 계산: 수량·단가를 고치면 금액도 따라간다), 다르면 그 금액을 직접 입력한 값으로 둔다.
  case when unit_price is not null and sum(amount) = round(unit_price * round(sum(quantity), 2)) then null else sum(amount) end
from (
  select
    d.order_date,
    d.product_name,
    d.supplier_id,
    d.quantity,
    d.unit_price,
    coalesce(d.purchase_price, round(d.unit_price * d.quantity)) as amount
  from (
    select
      db.order_date,
      coalesce(nullif(s.product_override, ''), oi.product_name_raw) as product_name,
      coalesce(s.supplier_id, p.supplier_id) as supplier_id,
      coalesce(s.quantity_override, oi.quantity - coalesce(oi.unshipped_quantity, 0)) as quantity,
      coalesce(s.purchase_unit_price, p.purchase_unit_price) as unit_price,
      s.purchase_price
    from public.order_items oi
    join public.daily_businesses db on db.id = oi.daily_business_id
    left join public.settlement_sales s on s.order_item_id = oi.id
    left join public.settlement_prices p
      on p.order_date = db.order_date
     and p.product_name = coalesce(nullif(s.product_override, ''), oi.product_name_raw)
    where oi.change_status <> 'cancelled'
  ) d
) lines
where quantity > 0
  and amount is not null
  and not exists (select 1 from public.settlement_purchase_entries)
group by order_date, product_name, supplier_id, unit_price
having round(sum(quantity), 2) > 0;

-- 상품명을 바꿀 때 정산의 이전 이름 행도 함께 바꾼다(0065의 함수에 매입 장부를 더한다). 권한은 0045와 같이 함수 안에서 확인한다.
create or replace function public.rename_purchase_product(p_old text, p_new text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.has_perm('products:edit') then
    raise exception 'permission denied' using errcode = '42501';
  end if;
  update public.settlement_purchases set product_name = p_new where product_name = p_old;
  update public.settlement_purchase_entries set product_name = p_new where product_name = p_old;
  -- 새 이름의 단가표 행이 같은 날 이미 있으면 그 행을 두고 이전 이름 행은 건드리지 않는다(기본키 충돌 방지).
  update public.settlement_prices p set product_name = p_new
    where p.product_name = p_old
      and not exists (select 1 from public.settlement_prices q where q.order_date = p.order_date and q.product_name = p_new);
end;
$$;
