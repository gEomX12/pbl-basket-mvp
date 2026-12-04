-- Разовая миграция: страница «Заявки» для администраторов лиги.
-- Выполните в Supabase → SQL Editor (один раз). Повторный запуск безопасен.
--
-- Что делает:
--   * у заявки появляется статус: new / accepted / rejected;
--   * у судьи — признак администратора is_admin;
--   * администраторы могут читать заявки и менять только их статус.
--
-- Назначить администратора (подставьте e-mail судьи):
--   update public.judges set is_admin = true
--   where user_id = (select id from auth.users where email = 'admin@example.com');

/* --------------------- Администраторы ---------------------------- */

alter table public.judges add column if not exists is_admin boolean not null default false;

-- Проверка «текущий пользователь — администратор». security definer:
-- функция видит таблицу judges целиком, не завися от её политик.
create or replace function public.is_league_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.judges where user_id = auth.uid() and is_admin);
$$;

revoke all on function public.is_league_admin() from public;
grant execute on function public.is_league_admin() to authenticated;

/* ------------------------ Статус заявки -------------------------- */

alter table public.applications add column if not exists status text not null default 'new';
alter table public.applications add column if not exists reviewed_at timestamptz;

alter table public.applications drop constraint if exists applications_status_check;
alter table public.applications add constraint applications_status_check
  check (status in ('new', 'accepted', 'rejected'));

-- Посетитель отправляет только новую заявку: принять её сам себе он не может.
drop policy if exists "applications insert for everyone" on public.applications;
create policy "applications insert for everyone"
  on public.applications for insert
  to anon, authenticated
  with check (status = 'new' and reviewed_at is null);

-- Читать заявки — только администраторам.
drop policy if exists "applications read for admins" on public.applications;
create policy "applications read for admins"
  on public.applications for select
  to authenticated
  using (public.is_league_admin());

-- Менять — только администраторам и только статус (см. права ниже).
drop policy if exists "applications update for admins" on public.applications;
create policy "applications update for admins"
  on public.applications for update
  to authenticated
  using (public.is_league_admin())
  with check (public.is_league_admin());

revoke update on public.applications from anon, authenticated;
grant update (status, reviewed_at) on public.applications to authenticated;
