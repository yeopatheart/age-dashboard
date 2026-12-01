-- 상품별로 마지막에 쓴 "강조할 상품" 색을 기억한다(2026-12-01). 여러 번 실행해도 같은 결과다.
-- 적용 순서: 이 SQL을 먼저 적용한 뒤 코드를 배포한다. 적용 전에도 강조는 동작하지만 색을 기억하지 않는다.
-- 날짜별 강조(daily_product_highlights)는 해제하면 줄이 지워지므로 기억을 따로 둔다.
-- 번호 0077은 아직 main에 없는 다른 작업(고객 발주 링크, 보류)이 쓰고 있어 건너뛴다.
create table if not exists public.product_highlight_colors (
  product_name text primary key,
  slot smallint not null check (slot between 0 and 5), -- src/lib/highlight-colors.ts의 색 자리
  updated_at timestamptz not null default now()
);

alter table public.product_highlight_colors enable row level security;

-- 강조 상품(daily_product_highlights)과 같은 범위: 로그인한 사용자 전체. 민감한 값이 아니다.
drop policy if exists "auth all product_highlight_colors" on public.product_highlight_colors;
create policy "auth all product_highlight_colors" on public.product_highlight_colors for all
  using ((select auth.role()) = 'authenticated') with check ((select auth.role()) = 'authenticated');

-- 되돌리기(필요할 때만):
-- drop table public.product_highlight_colors;
