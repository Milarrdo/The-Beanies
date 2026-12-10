-- Beanies v2: visit friends' cities + likes
-- Run once in Supabase → SQL Editor → New query → paste → Run

alter table public.profiles add column if not exists city jsonb;
alter table public.profiles add column if not exists likes integer not null default 0;

create table if not exists public.city_likes (
  user_id uuid not null references auth.users on delete cascade,
  target_id uuid not null references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, target_id)
);
alter table public.city_likes enable row level security;
drop policy if exists "own likes read" on public.city_likes;
create policy "own likes read" on public.city_likes for select to authenticated using (user_id = auth.uid());

create or replace function public.like_city(target uuid)
returns json language plpgsql security definer set search_path = public as $$
begin
  if target = auth.uid() then return json_build_object('ok', false, 'error', 'self'); end if;
  insert into public.city_likes(user_id, target_id) values (auth.uid(), target) on conflict do nothing;
  if not found then return json_build_object('ok', false, 'error', 'already'); end if;
  update public.profiles set likes = likes + 1 where id = target;
  return json_build_object('ok', true);
end $$;
revoke all on function public.like_city(uuid) from public;
grant execute on function public.like_city(uuid) to authenticated;
