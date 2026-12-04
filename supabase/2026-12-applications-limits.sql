-- Разовая миграция: лимиты длины полей заявки.
-- Выполните в Supabase → SQL Editor (один раз). Повторный запуск безопасен.
--
-- Если команда упадёт с ошибкой «violated by some row», значит в таблице уже
-- есть слишком длинная заявка: найдите её запросом ниже и удалите или сократите.
--   select id, team_name, char_length(roster) from public.applications
--   where char_length(roster) > 3000 or char_length(comment) > 1000
--      or char_length(team_name) not between 2 and 100;

alter table public.applications drop constraint if exists applications_length_check;
alter table public.applications add constraint applications_length_check check (
  char_length(team_name)    between 2 and 100 and
  char_length(captain_name) between 2 and 100 and
  char_length(phone)        <= 30   and
  char_length(email)        <= 254  and
  char_length(division)     <= 50   and
  char_length(roster)       between 1 and 3000 and
  char_length(comment)      <= 1000
);
