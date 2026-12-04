import { computeStandings, headToHead, type StandingRow } from '@/lib/standings';
import type { ArchivedMatch } from '@/types/match';

export interface TeamOutlook {
  team: string;
  /** Сыгранные матчи, победы и поражения в сезоне */
  g: number;
  w: number;
  l: number;
  /** Последние результаты, свежие первыми */
  form: StandingRow['form'];
  /** Победы в личных встречах с соперником */
  h2hWins: number;
  /** Шанс на победу, 0–100 */
  chance: number;
}

export interface MatchOutlook {
  home: TeamOutlook;
  away: TeamOutlook;
  /** Сыграно ли достаточно матчей, чтобы прогноз что-то значил */
  enoughData: boolean;
}

/**
 * Прогноз на матч по соотношению побед и поражений.
 *
 * Сила команды — доля побед со сглаживанием Лапласа: (В + 1) / (И + 2),
 * чтобы команда без игр считалась средней, а 1–0 не давало 100 %.
 * Две силы сводятся в вероятность по формуле log5 (Билл Джеймс):
 * P = a(1 − b) / (a(1 − b) + b(1 − a)).
 */
export function matchOutlook(match: ArchivedMatch, allMatches: ArchivedMatch[]): MatchOutlook {
  const season = allMatches.filter(
    (item) =>
      item.status === 'final' &&
      item.id !== match.id &&
      item.season === match.season &&
      item.division === match.division,
  );
  const rows = computeStandings(season);
  const h2h = headToHead(allMatches, match.home.name, match.away.name).filter(
    (item) => item.status === 'final' && item.id !== match.id,
  );

  const build = (team: string) => {
    const row = rows.find((item) => item.team === team);
    const h2hWins = h2h.filter((item) => {
      const isHome = item.home.name === team;
      const own = isHome ? item.home.score : item.away.score;
      const other = isHome ? item.away.score : item.home.score;
      return own > other;
    }).length;
    return {
      team,
      g: row?.g ?? 0,
      w: row?.w ?? 0,
      l: row?.l ?? 0,
      form: row?.form ?? [],
      h2hWins,
      strength: ((row?.w ?? 0) + 1) / ((row?.g ?? 0) + 2),
    };
  };

  const home = build(match.home.name);
  const away = build(match.away.name);
  const a = home.strength;
  const b = away.strength;
  const homeChance = Math.round(((a * (1 - b)) / (a * (1 - b) + b * (1 - a))) * 100);

  const strip = (team: typeof home, chance: number): TeamOutlook => ({
    team: team.team,
    g: team.g,
    w: team.w,
    l: team.l,
    form: team.form,
    h2hWins: team.h2hWins,
    chance,
  });

  return {
    home: strip(home, homeChance),
    away: strip(away, 100 - homeChance),
    enoughData: home.g > 0 || away.g > 0,
  };
}
