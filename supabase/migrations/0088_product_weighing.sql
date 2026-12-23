-- 상품마다 계량 화면에서 중량을 잴지 정한다 (결정: docs/decisions/2026-12-23-product-weighing-toggle.md).
--   products.needs_weighing: 끄면 그 상품은 계량 화면에 나오지 않는다. 처음 값은 켜짐이라 새 상품이 말없이 빠지지 않는다.
--   move_weigh_method: 상품 이름을 바꾸면 재는 방식(weigh_methods, 상품 이름으로 저장)도 새 이름으로 옮긴다.
--     상품을 고치는 사람에게 계량 권한이 없을 수 있어 표 주인 권한으로 돈다. 트리거로만 불리고 직접 부를 수 없다.
-- 여러 번 실행해도 같은 결과다. 적용 순서: 이 SQL을 먼저 적용한 뒤 코드를 배포한다.

alter table public.products add column if not exists needs_weighing boolean not null default true;

create or replace function public.move_weigh_method()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- 새 이름에 이미 정해 둔 방식이 있으면 그것을 쓰고, 옛 이름의 것은 지운다.
  insert into public.weigh_methods (product_name, method, updated_at, updated_by)
    select new.name, m.method, now(), m.updated_by from public.weigh_methods m where m.product_name = old.name
    on conflict (product_name) do nothing;
  delete from public.weigh_methods where product_name = old.name;
  return new;
end;
$$;
revoke all on function public.move_weigh_method() from public;

drop trigger if exists products_move_weigh_method on public.products;
create trigger products_move_weigh_method
  after update of name on public.products
  for each row when (old.name is distinct from new.name)
  execute function public.move_weigh_method();

-- 되돌리기(필요할 때만):
-- drop trigger products_move_weigh_method on public.products; drop function public.move_weigh_method();
-- alter table public.products drop column needs_weighing;
