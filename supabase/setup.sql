-- Beanies: accounts, cloud saves and friends leaderboard
-- Run once in Supabase → SQL Editor → New query → paste → Run

create table if not exists public.profiles (
  id uuid primary key references auth.users on delete cascade,
  nickname text not null default 'Barista',
  chain text not null default 'My Coffee',
  friend_code text unique not null,
  value bigint not null default 0,
  cups bigint not null default 0,
  updated_at timestamptz not null default now()
);

create table if not exists public.saves (
  user_id uuid primary key references auth.users on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.friends (
  user_id uuid not null references auth.users on delete cascade,
  friend_id uuid not null references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, friend_id)
);

alter table public.profiles enable row level security;
alter table public.saves enable row level security;
alter table public.friends enable row level security;

drop policy if exists "profiles readable" on public.profiles;
create policy "profiles readable" on public.profiles for select to authenticated using (true);
drop policy if exists "own profile insert" on public.profiles;
create policy "own profile insert" on public.profiles for insert to authenticated with check (id = auth.uid());
drop policy if exists "own profile update" on public.profiles;
create policy "own profile update" on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists "own save" on public.saves;
create policy "own save" on public.saves for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "own friends read" on public.friends;
create policy "own friends read" on public.friends for select to authenticated using (user_id = auth.uid());
drop policy if exists "own friends delete" on public.friends;
create policy "own friends delete" on public.friends for delete to authenticated using (user_id = auth.uid());

-- adding a friend by code creates the friendship in both directions
create or replace function public.add_friend(code text)
returns json language plpgsql security definer set search_path = public as $$
declare fid uuid;
begin
  select id into fid from public.profiles where friend_code = upper(trim(code));
  if fid is null then return json_build_object('ok', false, 'error', 'not_found'); end if;
  if fid = auth.uid() then return json_build_object('ok', false, 'error', 'self'); end if;
  insert into public.friends(user_id, friend_id) values (auth.uid(), fid) on conflict do nothing;
  insert into public.friends(user_id, friend_id) values (fid, auth.uid()) on conflict do nothing;
  return json_build_object('ok', true);
end $$;
revoke all on function public.add_friend(text) from public;
grant execute on function public.add_friend(text) to authenticated;
