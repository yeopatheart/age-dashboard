-- 강조 색을 6개에서 12개로 늘린다(2026-12-01). 여러 번 실행해도 같은 결과다.
-- 적용 순서: 이 SQL을 먼저 적용한 뒤 코드를 배포한다. 적용 전에도 강조·색 선택은 동작하지만 7~12번 색은 기억하지 못한다.
-- 적용했으면 바로 배포한다: 그 사이에 옛 코드로 7번째 상품이나 같은 색을 새로 켜면 그 상품은 배포 후 색이 달라진다.
--
-- 날짜별 강조의 색은 position을 색 개수로 나눈 나머지다. 색 개수가 6 → 12가 되면 6 이상인 position의 색이 달라지므로,
-- 보이는 색이 그대로이게 번호를 옮긴다: 새 번호 = (옛 번호 % 6) + 12 * (옛 번호 / 6).
-- 새 번호는 6으로 나눠도, 12로 나눠도 같은 색 자리라서 SQL 적용 뒤 배포 전(옛 코드)에도, 배포를 되돌려도 색이 같다.
-- 번호는 한 번만 옮겨야 한다(새 코드가 저장한 7~12번 색을 다시 옮기면 안 된다). 색 기억의 범위가 아직 0~5일 때만 실행한다.
do $$
begin
  if exists (
    select 1 from pg_constraint
    where conrelid = 'public.product_highlight_colors'::regclass
      and conname = 'product_highlight_colors_slot_check'
      and pg_get_constraintdef(oid) like '%<= 5)%'
  ) then
    update public.daily_product_highlights set position = (position % 6) + 12 * (position / 6) where position >= 6;
    alter table public.product_highlight_colors drop constraint product_highlight_colors_slot_check;
    alter table public.product_highlight_colors add constraint product_highlight_colors_slot_check check (slot between 0 and 11);
  end if;
end $$;

-- 확인: 결과에 "<= 11"이 보이면 적용된 것이다. "<= 5"가 남아 있으면 적용되지 않은 것이다.
select pg_get_constraintdef(oid) as slot_range
from pg_constraint
where conrelid = 'public.product_highlight_colors'::regclass and contype = 'c';

-- 되돌리기: 코드만 이전 배포로 되돌리면 된다(옛 코드도 옮긴 번호를 같은 색으로 읽고, 7~12번 색은 앞 6색으로 보인다). SQL은 되돌리지 않는다.
