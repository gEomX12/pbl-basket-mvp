'use client';

import { getSupabase, isSupabaseConfigured, TABLES } from '@/lib/supabase';
import { loadRequests, updateRequest } from '@/lib/storage';
import type { ApplicationStatus, TeamRequest } from '@/types/match';

/**
 * Заявки команд.
 *
 * Система записи — таблица `applications` в Supabase. Локальная копия в
 * localStorage нужна только для списка «мои заявки» в этом браузере:
 * читать чужие заявки с клиента нельзя, там персональные данные.
 */

/**
 * Максимальная длина полей заявки. Те же лимиты стоят в базе
 * (`supabase/schema.sql`), так что скриптом длиннее не отправить.
 */
export const APPLICATION_LIMITS = {
  teamName: 100,
  captain: 100,
  phone: 30,
  email: 254,
  division: 50,
  roster: 3000,
  comment: 1000,
  /** Одно имя игрока — в составе их до 20 */
  playerName: 60,
} as const;

export interface ApplicationInput {
  teamName: string;
  captain: string;
  phone: string;
  email: string;
  division: string;
  roster: string;
  comment: string;
}

/** Строка таблицы `applications`. */
type Row = {
  team_name: string;
  captain_name: string;
  phone: string;
  email: string;
  division: string;
  roster: string;
  comment: string;
};

const toRow = (input: ApplicationInput): Row => ({
  team_name: input.teamName.trim(),
  captain_name: input.captain.trim(),
  phone: input.phone.trim(),
  email: input.email.trim(),
  division: input.division,
  roster: input.roster.trim(),
  comment: input.comment.trim(),
});

export type SubmitResult =
  | { ok: true; stored: 'supabase' | 'local'; request: TeamRequest }
  | { ok: false; error: string };

export async function submitApplication(input: ApplicationInput): Promise<SubmitResult> {
  const request: TeamRequest = {
    id: `req-${Date.now()}`,
    createdAt: new Date().toISOString(),
    status: 'new',
    teamName: input.teamName.trim(),
    captain: input.captain.trim(),
    phone: input.phone.trim(),
    email: input.email.trim(),
    division: input.division,
    roster: input.roster.trim(),
    comment: input.comment.trim(),
  };

  const supabase = getSupabase();

  if (!supabase) {
    // Без настроенного Supabase заявка всё равно не теряется.
    return { ok: true, stored: 'local', request };
  }

  const { error } = await supabase.from(TABLES.applications).insert(toRow(input));

  if (error) {
    return {
      ok: false,
      error: `Не удалось отправить заявку: ${error.message}. Попробуйте ещё раз или напишите нам.`,
    };
  }

  return { ok: true, stored: 'supabase', request };
}

export { isSupabaseConfigured };

/* ------------------- Разбор заявок администратором ------------------- */

/** Полная строка таблицы — её читает только администратор (RLS). */
type FullRow = Row & {
  id: number;
  created_at: string;
  status: ApplicationStatus | null;
  reviewed_at: string | null;
};

const fromRow = (row: FullRow): TeamRequest => ({
  id: String(row.id),
  createdAt: row.created_at,
  teamName: row.team_name,
  captain: row.captain_name,
  phone: row.phone,
  email: row.email,
  division: row.division,
  roster: row.roster,
  comment: row.comment,
  status: row.status ?? 'new',
  reviewedAt: row.reviewed_at,
});

export type ListResult =
  | { ok: true; source: 'supabase' | 'local'; items: TeamRequest[] }
  | { ok: false; error: string };

/**
 * Все заявки, свежие первыми. Без Supabase — локальные заявки этого браузера,
 * чтобы страницу можно было проверить в демо-режиме.
 */
export async function listApplications(): Promise<ListResult> {
  const supabase = getSupabase();
  if (!supabase) return { ok: true, source: 'local', items: loadRequests() };

  const { data, error } = await supabase
    .from(TABLES.applications)
    .select('*')
    .order('created_at', { ascending: false })
    .limit(500);

  if (error) {
    return {
      ok: false,
      error: /status|column/i.test(error.message)
        ? 'В базе нет колонки статуса. Выполните supabase/2026-12-applications-admin.sql в SQL Editor.'
        : `Не удалось загрузить заявки: ${error.message}`,
    };
  }
  return { ok: true, source: 'supabase', items: (data as FullRow[]).map(fromRow) };
}

export async function setApplicationStatus(
  id: string,
  status: ApplicationStatus,
): Promise<{ ok: true; reviewedAt: string | null } | { ok: false; error: string }> {
  const reviewedAt = status === 'new' ? null : new Date().toISOString();
  const supabase = getSupabase();

  if (!supabase) {
    updateRequest(id, { status, reviewedAt });
    return { ok: true, reviewedAt };
  }

  // select() после update: если RLS не пустил, вернётся пустой список, а не ошибка.
  const { data, error } = await supabase
    .from(TABLES.applications)
    .update({ status, reviewed_at: reviewedAt })
    .eq('id', Number(id))
    .select('id');

  if (error) return { ok: false, error: `Не удалось сохранить: ${error.message}` };
  if (!data || data.length === 0) {
    return { ok: false, error: 'Нет прав на изменение заявки — войдите как администратор.' };
  }
  return { ok: true, reviewedAt };
}
