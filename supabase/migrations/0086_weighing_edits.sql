-- 계량대 패드 기록 고치기: 옮기기·무게 맞교환 (결정: docs/decisions/2026-12-23-weighing-records-edit.md).
--   weighings.edited_at: 옮기거나 맞바꾼 마지막 시각. 화면에 "수정됨"을 표시한다. 비어 있으면 고친 적이 없다.
--   swap_weighings(a, b): 두 기록이 서로의 고객 자리(주문 줄·고객·박스·끝냄 표시)를 한 번에 맞바꾼다.
--     무게·마리 수·측정 시각·라벨 출력 시각은 생선을 따라가므로 기록에 그대로 둔다. 한쪽만 바뀌는 일이 없게 함수 하나로 한다.
-- 권한: 함수는 부른 사람의 권한으로 돌아서 weighings의 RLS(weighing:view)를 그대로 따른다.
-- 여러 번 실행해도 같은 결과다. 적용 순서: 이 SQL을 먼저 적용한 뒤 코드를 배포한다(없으면 계량 화면이 "DB 업데이트 필요" 안내로 열린다).

alter table public.weighings add column if not exists edited_at timestamptz;

create or replace function public.swap_weighings(p_a uuid, p_b uuid)
returns void
language plpgsql
set search_path = public
as $$
declare
  v_a public.weighings%rowtype;
  v_b public.weighings%rowtype;
begin
  if p_a is null or p_b is null or p_a = p_b then
    raise exception '서로 다른 두 기록을 골라야 해요.';
  end if;

  -- 두 줄을 id 순서로 잠가, 동시에 바꾸거나 지우는 경우에도 한 번에 하나씩 처리한다.
  perform 1 from public.weighings where id in (p_a, p_b) order by id for update;
  select * into v_a from public.weighings where id = p_a and voided_at is null;
  select * into v_b from public.weighings where id = p_b and voided_at is null;
  if v_a.id is null or v_b.id is null then
    raise exception '지워졌거나 저장되지 않은 기록이에요.';
  end if;
  if v_a.order_item_id is null or v_b.order_item_id is null then
    raise exception '지워진 주문의 기록은 바꿀 수 없어요.';
  end if;
  if v_a.order_date <> v_b.order_date or v_a.order_date <> (now() at time zone 'Asia/Seoul')::date then
    raise exception '오늘 기록끼리만 바꿀 수 있어요.';
  end if;
  if (v_a.pieces is null) <> (v_b.pieces is null) then
    raise exception '재는 방식이 다른 기록은 바꿀 수 없어요.';
  end if;

  update public.weighings
    set order_item_id = v_b.order_item_id, daily_business_id = v_b.daily_business_id, product_name = v_b.product_name,
        customer_name = v_b.customer_name, box_no = v_b.box_no, closes_line = v_b.closes_line, edited_at = now()
    where id = p_a;
  update public.weighings
    set order_item_id = v_a.order_item_id, daily_business_id = v_a.daily_business_id, product_name = v_a.product_name,
        customer_name = v_a.customer_name, box_no = v_a.box_no, closes_line = v_a.closes_line, edited_at = now()
    where id = p_b;
end;
$$;

-- 되돌리기(필요할 때만):
-- drop function public.swap_weighings(uuid, uuid);
-- alter table public.weighings drop column edited_at;
