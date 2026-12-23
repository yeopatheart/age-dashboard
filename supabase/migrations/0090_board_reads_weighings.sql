-- 주문 목록(칠판)이 잰 무게를 보여 준다 (결정: docs/decisions/2026-12-24-board-weights.md).
--   1) 주문 목록을 볼 수 있는 계정이 잰 무게와 물량 부족을 읽게 한다. 읽기만 더하고 쓰기는 0084·0087 그대로다.
--   2) 무게를 담으면 칠판이 바로 알 수 있게 실시간 발행에 weighings를 넣는다.
-- 여러 번 실행해도 같은 결과다. 배포보다 늦게 적용돼도 주문 목록은 그대로 열리고 숫자만 안 보인다.

drop policy if exists "weighings select board" on public.weighings;
create policy "weighings select board" on public.weighings for select using ((select public.has_perm('dashboard:view')));

drop policy if exists "weigh_shortages select board" on public.weigh_shortages;
create policy "weigh_shortages select board" on public.weigh_shortages for select using ((select public.has_perm('dashboard:view')));

do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'weighings') then
    alter publication supabase_realtime add table public.weighings;
  end if;
end $$;

-- 되돌리기(필요할 때만):
-- drop policy "weighings select board" on public.weighings;
-- drop policy "weigh_shortages select board" on public.weigh_shortages;
-- alter publication supabase_realtime drop table public.weighings;
