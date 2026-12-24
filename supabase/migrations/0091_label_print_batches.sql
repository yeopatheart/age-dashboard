-- 라벨 일괄 출력 기록과 "이어서 출력"(결정: docs/decisions/2026-12-24-label-resume-print.md). 여러 번 실행해도 같은 결과다.
-- 적용 순서: 이 SQL을 먼저 적용한 뒤 코드를 배포한다. 없어도 일괄 출력은 되고, 이어서 출력과 멈춤 기록만 쓸 수 없다.
--
-- 일괄 출력 한 번 = 한 행. items = [{ daily_business_id, seq, business, terminal }] — 프린터로 보낸 순서 그대로.
--   kind: new = 아직 안 뽑은 라벨, all = 전체 다시 출력, resume = 멈춘 곳부터 이어서 출력
-- resume 행이 곧 멈춤 기록이다: resumed_from(멈춘 출력)이 stalled_after장까지 나오고 멈췄다.
--   stall_light(그때 프린터 불빛)·stall_fixes(어떻게 했는지)는 이어서 출력한 뒤 화면에서 물어 채운다(비어 있을 수 있다).
-- resumed_from은 유일하다: 두 화면에서 같은 출력을 동시에 이어서 출력해 라벨이 두 벌 나오는 것을 막는다.
create table if not exists public.label_print_batches (
  id uuid primary key default gen_random_uuid(),
  order_date date not null,
  kind text not null check (kind in ('new', 'all', 'resume')),
  items jsonb not null check (jsonb_typeof(items) = 'array'),
  label_count integer generated always as (jsonb_array_length(items)) stored,
  resumed_from uuid unique references public.label_print_batches(id) on delete cascade,
  stalled_after integer check (stalled_after >= 0),
  stall_light text check (stall_light in ('red_blink', 'red_on', 'blue', 'purple', 'off', 'unknown')),
  stall_fixes text[] check (stall_fixes <@ array['queue', 'power', 'paper', 'cover', 'cable', 'none']),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  constraint label_print_batches_resume_shape check ((kind = 'resume') = (resumed_from is not null and stalled_after is not null))
);

create index if not exists label_print_batches_date_idx on public.label_print_batches (order_date, created_at desc);
create index if not exists label_print_batches_created_idx on public.label_print_batches (created_at desc);

alter table public.label_print_batches enable row level security;

drop policy if exists "label_print_batches select" on public.label_print_batches;
drop policy if exists "label_print_batches insert" on public.label_print_batches;
drop policy if exists "label_print_batches update" on public.label_print_batches;
create policy "label_print_batches select" on public.label_print_batches for select using (
  (select public.has_perm('packing:view')) or (select public.has_perm('labels:view'))
);
create policy "label_print_batches insert" on public.label_print_batches for insert with check (
  created_by = (select auth.uid()) and (select public.has_perm('packing:print'))
);
create policy "label_print_batches update" on public.label_print_batches for update
  using ((select public.has_perm('packing:print'))) with check ((select public.has_perm('packing:print')));
-- 고칠 수 있는 것은 불빛과 조치뿐이다(보낸 목록은 바꾸지 않는다). 삭제 정책은 없다.
revoke update on public.label_print_batches from anon, authenticated;
grant update (stall_light, stall_fixes) on public.label_print_batches to authenticated;

-- 되돌리기(필요할 때만):
-- drop table public.label_print_batches;
