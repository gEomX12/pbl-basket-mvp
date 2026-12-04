'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useJudge } from '@/lib/judge-auth';
import { listApplications, setApplicationStatus } from '@/lib/applications';
import { fmtDate } from '@/lib/format';
import { Card, EmptyState, RouteFallback, SectionTitle, Tabs, btn, inputClass } from '@/components/ui';
import type { ApplicationStatus, TeamRequest } from '@/types/match';

type Filter = ApplicationStatus | 'all';

const STATUS: Record<ApplicationStatus, { label: string; className: string }> = {
  new: { label: 'Новая', className: 'bg-accentsoft text-accent' },
  accepted: { label: 'Принята', className: 'bg-win/15 text-win' },
  rejected: { label: 'Отклонена', className: 'bg-loss/15 text-loss' },
};

/** Строка состава «Фамилия Имя, номер, позиция» → поля. */
function parseRoster(roster: string) {
  return roster
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [name = '', second = '', ...rest] = line.split(',').map((part) => part.trim());
      const hasNumber = /^\d{1,2}$/.test(second);
      return {
        name,
        number: hasNumber ? second : '',
        position: (hasNumber ? rest : [second, ...rest]).filter(Boolean).join(', '),
      };
    });
}

function dateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const time = date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  return `${fmtDate(iso.slice(0, 10))}, ${time}`;
}

function ApplicationCard({
  item,
  busy,
  onStatus,
}: {
  item: TeamRequest;
  busy: boolean;
  onStatus: (status: ApplicationStatus) => void;
}) {
  const [open, setOpen] = useState(item.status === 'new');
  const players = useMemo(() => parseRoster(item.roster), [item.roster]);
  const status = STATUS[item.status] ?? STATUS.new;

  return (
    <Card className="overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-left hover:bg-surface2"
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate text-base font-black">{item.teamName}</span>
          <span className="block text-xs text-muted">
            {item.division || 'Дивизион не указан'} · {players.length} игр. · {dateTime(item.createdAt)}
          </span>
        </span>
        <span className={`rounded-md px-2 py-0.5 text-[11px] font-black ${status.className}`}>
          {status.label}
        </span>
        <span aria-hidden className={`text-muted transition ${open ? 'rotate-180' : ''}`}>▾</span>
      </button>

      {open && (
        <div className="space-y-4 border-t border-line px-4 py-4">
          <dl className="grid gap-3 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-[11px] font-bold uppercase tracking-wider text-muted">Капитан</dt>
              <dd className="font-semibold">{item.captain}</dd>
            </div>
            <div>
              <dt className="text-[11px] font-bold uppercase tracking-wider text-muted">Телефон</dt>
              <dd>
                <a href={`tel:${item.phone.replace(/[^\d+]/g, '')}`} className="font-semibold text-accent hover:underline">
                  {item.phone}
                </a>
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-[11px] font-bold uppercase tracking-wider text-muted">E-mail</dt>
              <dd className="truncate">
                <a href={`mailto:${item.email}`} className="font-semibold text-accent hover:underline">
                  {item.email}
                </a>
              </dd>
            </div>
          </dl>

          <div>
            <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-muted">
              Состав · {players.length}
            </h3>
            <ul className="grid gap-1.5 sm:grid-cols-2">
              {players.map((player, index) => (
                <li key={`${player.name}-${index}`} className="flex items-center gap-2.5 rounded-lg bg-surface2 px-2.5 py-1.5">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-surface font-mono text-[11px] font-black">
                    {player.number || '—'}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-sm font-semibold">{player.name}</span>
                  {player.position && <span className="shrink-0 text-xs text-muted">{player.position}</span>}
                </li>
              ))}
            </ul>
          </div>

          {item.comment && (
            <div>
              <h3 className="mb-1 text-[11px] font-bold uppercase tracking-wider text-muted">Комментарий</h3>
              <p className="whitespace-pre-line text-sm">{item.comment}</p>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
            {item.status !== 'accepted' && (
              <button
                type="button"
                disabled={busy}
                onClick={() => onStatus('accepted')}
                className="rounded-lg bg-win px-4 py-2 text-sm font-bold text-white transition hover:brightness-110 disabled:opacity-50"
              >
                ✓ Принять
              </button>
            )}
            {item.status !== 'rejected' && (
              <button
                type="button"
                disabled={busy}
                onClick={() => onStatus('rejected')}
                className="rounded-lg border border-loss/50 px-4 py-2 text-sm font-bold text-loss transition hover:bg-loss/10 disabled:opacity-50"
              >
                ✕ Отклонить
              </button>
            )}
            {item.status !== 'new' && (
              <button type="button" disabled={busy} onClick={() => onStatus('new')} className={btn.ghost}>
                Вернуть в новые
              </button>
            )}
            {item.reviewedAt && (
              <span className="ml-auto text-[11px] text-muted">Решение: {dateTime(item.reviewedAt)}</span>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}

function ApplicationsBoard() {
  const [items, setItems] = useState<TeamRequest[] | null>(null);
  const [source, setSource] = useState<'supabase' | 'local'>('supabase');
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<Filter>('new');
  const [query, setQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError('');
    const result = await listApplications();
    if (!result.ok) {
      setError(result.error);
      setItems([]);
      return;
    }
    setSource(result.source);
    setItems(result.items);
  }, []);

  useEffect(() => {
    // Загрузка данных при открытии страницы.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const changeStatus = async (id: string, status: ApplicationStatus) => {
    setBusyId(id);
    const result = await setApplicationStatus(id, status);
    setBusyId(null);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setError('');
    setItems((prev) =>
      prev?.map((item) => (item.id === id ? { ...item, status, reviewedAt: result.reviewedAt } : item)) ?? prev,
    );
  };

  const counts = useMemo(() => {
    const all = items ?? [];
    return {
      all: all.length,
      new: all.filter((item) => item.status === 'new').length,
      accepted: all.filter((item) => item.status === 'accepted').length,
      rejected: all.filter((item) => item.status === 'rejected').length,
    };
  }, [items]);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return (items ?? []).filter(
      (item) =>
        (filter === 'all' || item.status === filter) &&
        (!needle ||
          [item.teamName, item.captain, item.phone, item.email, item.roster]
            .join(' ')
            .toLowerCase()
            .includes(needle)),
    );
  }, [items, filter, query]);

  return (
    <section className="mx-auto max-w-4xl">
      <SectionTitle
        title="Заявки команд"
        subtitle={
          source === 'local'
            ? 'Демо-режим: Supabase не подключён, показаны заявки из этого браузера'
            : 'Все заявки, отправленные через форму на главной'
        }
        action={
          <button type="button" onClick={() => void load()} className={btn.ghost}>
            ↻ Обновить
          </button>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Tabs
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'new', label: `Новые · ${counts.new}` },
            { value: 'accepted', label: `Принятые · ${counts.accepted}` },
            { value: 'rejected', label: `Отклонённые · ${counts.rejected}` },
            { value: 'all', label: `Все · ${counts.all}` },
          ]}
        />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Поиск: команда, капитан, телефон, игрок"
          className={`${inputClass} sm:max-w-xs`}
        />
      </div>

      {error && (
        <p className="mb-4 rounded-lg border border-loss/40 bg-loss/10 px-3 py-2 text-sm font-semibold text-loss">
          {error}
        </p>
      )}

      {items === null ? (
        <EmptyState text="Загрузка заявок…" />
      ) : visible.length === 0 ? (
        <EmptyState
          text={
            counts.all === 0
              ? 'Заявок пока нет.'
              : query
                ? 'Ничего не найдено.'
                : 'В этом разделе заявок нет.'
          }
        />
      ) : (
        <div className="space-y-3">
          {visible.map((item) => (
            <ApplicationCard
              key={item.id}
              item={item}
              busy={busyId === item.id}
              onStatus={(status) => void changeStatus(item.id, status)}
            />
          ))}
        </div>
      )}
    </section>
  );
}

/** Разбор заявок — только для администраторов лиги. */
export default function ApplicationsPage() {
  const judge = useJudge();

  if (judge.status === 'loading') return <RouteFallback />;

  if (judge.status !== 'signed-in' || !judge.judge.isAdmin) {
    return (
      <section className="mx-auto max-w-md">
        <SectionTitle title="Заявки команд" subtitle="Доступ только для администраторов лиги" />
        <Card className="space-y-3 p-5">
          <p className="text-sm text-muted">
            {judge.status === 'signed-in'
              ? 'У вашего аккаунта нет прав администратора. Обратитесь к администратору лиги.'
              : 'Войдите под аккаунтом администратора, чтобы просматривать заявки.'}
          </p>
          {judge.status !== 'signed-in' && (
            <Link href="/login" className={`${btn.primary} w-full`}>Вход для судей</Link>
          )}
        </Card>
      </section>
    );
  }

  return <ApplicationsBoard />;
}
