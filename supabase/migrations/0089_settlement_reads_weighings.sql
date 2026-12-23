-- 정산을 볼 수 있는 계정이 잰 무게도 읽게 한다 (결정: docs/decisions/2026-12-24-settlement-weights.md).
--   0084는 계량 권한(weighing:view)만 읽게 했다. 정산은 잰 무게를 수량으로 쓰므로, 정산 권한만 있는 계정에는 무게가 빈 것으로 보여 같은 날 금액이 사람마다 달라진다.
--   읽기만 더한다. 쓰기는 0084 그대로다.
-- 여러 번 실행해도 같은 결과다. 적용 순서: 이 SQL을 먼저 적용한 뒤 코드를 배포한다.

drop policy if exists "weighings select settlement" on public.weighings;
create policy "weighings select settlement" on public.weighings for select using ((select public.has_perm('settlement:view')));

-- 되돌리기(필요할 때만):
-- drop policy "weighings select settlement" on public.weighings;
