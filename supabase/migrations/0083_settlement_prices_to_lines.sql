-- 정산 화면에서 "오늘의 품목 단가"를 없앤다(결정: docs/decisions/2026-12-10-settlement-screen-layout.md).
-- 지금까지 줄은 "줄에서 고친 단가 ?? 날짜별 품목 단가표(settlement_prices)"를 따랐다. 코드가 단가표를 더 읽지 않으므로,
-- 그 단가를 따르던 줄(줄에 단가가 없는 줄)에 단가표 값을 줄 단가로 복사해서 과거 판매가·영수증 금액이 그대로 보이게 한다.
-- 줄에 이미 단가가 있으면 건드리지 않고, 다시 실행해도 같은 결과다. 단가표 테이블은 지우지 않는다(지우기는 별도 마이그레이션).
insert into public.settlement_sales (order_item_id, unit_price)
select oi.id, p.sale_unit_price
from public.settlement_prices p
join public.daily_businesses db on db.order_date = p.order_date
join public.order_items oi on oi.daily_business_id = db.id and oi.change_status <> 'cancelled'
left join public.settlement_sales s on s.order_item_id = oi.id
where p.sale_unit_price is not null
  and p.product_name = coalesce(nullif(s.product_override, ''), oi.product_name_raw)
  and s.unit_price is null
on conflict (order_item_id) do update set unit_price = excluded.unit_price
  where public.settlement_sales.unit_price is null;
