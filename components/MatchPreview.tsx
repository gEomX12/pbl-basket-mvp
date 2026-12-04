'use client';

import { rosterOf } from '@/lib/league-data';
import { jersey } from '@/lib/format';
import type { MatchOutlook, TeamOutlook } from '@/lib/prediction';
import { Card, FormDots, TeamBadge } from '@/components/ui';

function winRate(team: TeamOutlook): string {
  return team.g ? `${Math.round((team.w / team.g) * 100)}%` : '—';
}

/** Шансы на победу: полоса с процентами и короткая сводка по каждой команде. */
export function WinChances({ outlook }: { outlook: MatchOutlook }) {
  const { home, away } = outlook;
  const favourite = home.chance === away.chance ? null : home.chance > away.chance ? home : away;

  const rows: { label: string; home: React.ReactNode; away: React.ReactNode }[] = [
    { label: 'Победы — поражения', home: `${home.w} — ${home.l}`, away: `${away.w} — ${away.l}` },
    { label: 'Процент побед', home: winRate(home), away: winRate(away) },
    { label: 'Последние игры', home: <FormDots form={home.form} />, away: <FormDots form={away.form} /> },
    { label: 'Личные встречи', home: home.h2hWins, away: away.h2hWins },
  ];

  return (
    <Card className="p-5">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-base font-black">Шансы на победу</h2>
        <span className="text-xs text-muted">
          {favourite ? (
            <>
              Фаворит — <span className="font-bold text-fg">{favourite.team}</span>
            </>
          ) : (
            'Шансы равны'
          )}
        </span>
      </div>

      <div className="mb-2 flex items-end justify-between">
        <span className={`font-mono text-3xl font-black tabular-nums ${home.chance >= away.chance ? 'text-accent' : ''}`}>
          {home.chance}%
        </span>
        <span className={`font-mono text-3xl font-black tabular-nums ${away.chance >= home.chance ? 'text-accent' : ''}`}>
          {away.chance}%
        </span>
      </div>
      <div className="flex h-3 overflow-hidden rounded-full bg-surface2">
        <div className="h-full bg-accent transition-all" style={{ width: `${home.chance}%` }} />
        <div className="h-full bg-muted/40 transition-all" style={{ width: `${away.chance}%` }} />
      </div>
      <div className="mt-1.5 flex justify-between gap-4 text-xs font-bold">
        <span className="truncate">{home.team}</span>
        <span className="truncate text-right">{away.team}</span>
      </div>

      <dl className="mt-5 divide-y divide-line border-t border-line text-sm">
        {rows.map((row) => (
          <div key={row.label} className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 py-2.5">
            <dd className="font-bold tabular-nums">{row.home}</dd>
            <dt className="text-center text-xs text-muted">{row.label}</dt>
            <dd className="flex justify-end font-bold tabular-nums">{row.away}</dd>
          </div>
        ))}
      </dl>

      <p className="mt-3 text-[11px] text-muted">
        {outlook.enoughData
          ? 'Расчёт по соотношению побед и поражений в текущем сезоне. Это ориентир, а не гарантия.'
          : 'В этом сезоне команды ещё не играли — пока шансы считаются равными.'}
      </p>
    </Card>
  );
}

/** Заявочный состав команды на матч. */
export function MatchRoster({ team, side }: { team: string; side: string }) {
  const roster = rosterOf(team);
  return (
    <Card className="overflow-hidden">
      <div className="flex items-center gap-3 border-b border-line px-4 py-3">
        <TeamBadge team={team} size="sm" />
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-sm font-black">{team}</h3>
          <p className="text-[11px] text-muted">{side}</p>
        </div>
        <span className="rounded-md bg-surface2 px-2 py-0.5 text-[11px] font-bold text-muted">
          {roster.length} игр.
        </span>
      </div>
      {roster.length === 0 ? (
        <p className="px-4 py-6 text-center text-xs text-muted">Состав ещё не заявлен.</p>
      ) : (
        <ul className="divide-y divide-line">
          {roster.map((player) => (
            <li key={player.name} className="flex items-center gap-3 px-4 py-2">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-surface2 font-mono text-[11px] font-black">
                {jersey(player.number)}
              </span>
              <span className="min-w-0 flex-1 truncate text-sm font-semibold">{player.name}</span>
              <span className="shrink-0 text-xs text-muted">{player.position}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
