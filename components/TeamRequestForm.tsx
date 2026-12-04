'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useLeague } from '@/lib/providers';
import { useClientStore, useHydrated } from '@/lib/client-store';
import { DRAFT_KEYS, clearDraft, loadDraft, saveDraft } from '@/lib/form-draft';
import { loadRequests, saveRequest } from '@/lib/storage';
import { APPLICATION_LIMITS as LIMITS, submitApplication } from '@/lib/applications';
import { isSupabaseConfigured } from '@/lib/supabase';
import { fmtDate } from '@/lib/format';
import { CONTACT_EMAIL } from '@/components/Footer';
import Toast, { type ToastTone } from '@/components/Toast';
import { Card, SectionTitle, btn, inputClass, labelClass } from '@/components/ui';
import type { TeamRequest } from '@/types/match';

type PlayerRow = { name: string; number: string; position: string };

type Form = Omit<TeamRequest, 'id' | 'createdAt' | 'status' | 'roster'> & {
  players: PlayerRow[];
};

const POSITIONS = [
  'Разыгрывающий',
  'Атакующий защитник',
  'Лёгкий форвард',
  'Тяжёлый форвард',
  'Центровой',
] as const;

/** Сколько строк для игроков показываем сразу. */
const START_ROWS = 6;
const MIN_PLAYERS = 5;
const MAX_PLAYERS = 20;

const emptyRow = (): PlayerRow => ({ name: '', number: '', position: '' });
const emptyRows = () => Array.from({ length: START_ROWS }, emptyRow);

const EMPTY: Omit<Form, 'players'> = {
  teamName: '',
  captain: '',
  phone: '',
  email: '',
  division: '',
  comment: '',
};

const blankForm = (division: string): Form => ({ ...EMPTY, division, players: emptyRows() });

const filled = (rows: PlayerRow[]) => rows.filter((row) => row.name.trim());

/** В базу состав уходит текстом: «Фамилия Имя, номер, позиция» — по строке на игрока. */
const rosterText = (rows: PlayerRow[]) =>
  filled(rows)
    .map((row) => [row.name.trim(), row.number.trim(), row.position].filter(Boolean).join(', '))
    .join('\n');

/** Старые черновики хранили состав одной строкой — разбираем её по полям. */
function restoreDraft(draft: Partial<Form> & { roster?: string }): Partial<Form> {
  if (Array.isArray(draft.players)) return draft;
  const rows: PlayerRow[] = (draft.roster ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [name = '', number = '', ...rest] = line.split(',').map((part) => part.trim());
      const position = rest.join(', ');
      return {
        name,
        number: /^\d{1,2}$/.test(number) ? number : '',
        position: POSITIONS.find((item) => item.toLowerCase() === position.toLowerCase()) ?? '',
      };
    });
  const { roster: _roster, ...rest } = draft;
  void _roster;
  return { ...rest, players: [...rows, ...emptyRows()].slice(0, Math.max(START_ROWS, rows.length)) };
}

/** Готовый набор для демонстрации — заполняет форму в один клик. */
const DEMO: Omit<Form, 'division'> = {
  teamName: 'Ertys Warriors',
  captain: 'Асылбек Жумагулов',
  phone: '+7 701 345 67 89',
  email: 'ertys.warriors@gmail.com',
  players: [
    { name: 'Жумагулов Асылбек', number: '7', position: 'Разыгрывающий' },
    { name: 'Ковалёв Денис', number: '10', position: 'Атакующий защитник' },
    { name: 'Темирбаев Санжар', number: '14', position: 'Лёгкий форвард' },
    { name: 'Шмидт Виктор', number: '23', position: 'Тяжёлый форвард' },
    { name: 'Оспанов Ержан', number: '32', position: 'Центровой' },
    { name: 'Калиев Мирас', number: '5', position: 'Атакующий защитник' },
    { name: 'Лаптев Григорий', number: '8', position: 'Лёгкий форвард' },
    { name: 'Беляев Станислав', number: '21', position: 'Центровой' },
  ],
  comment: 'Играем с 2021 года, свой зал в Павлодаре. Удобные дни — суббота и воскресенье.',
};

const NO_REQUESTS: TeamRequest[] = [];

const isBlank = (value: Form) =>
  Object.entries(value).every(([key, text]) => key === 'division' || key === 'players' || !String(text).trim()) &&
  value.players.every((row) => !row.name.trim() && !row.number.trim() && !row.position);

/** Кнопка автозаполнения нужна только при разработке — на сайте её нет. */
const SHOW_DEMO = process.env.NODE_ENV === 'development';

/**
 * Открытая форма заявки для капитанов — без регистрации.
 * Живёт на главной странице в блоке `#request`.
 *
 * Как и столик, монтируется с `key` по готовности гидратации,
 * поэтому черновик подставляется прямо в инициализатор `useState`.
 */
function RequestForm({
  initial,
  canPersist,
}: {
  initial: Partial<Form> | null;
  canPersist: boolean;
}) {
  const { divisions } = useLeague();
  const [form, setForm] = useState<Form>(() => ({
    ...blankForm(divisions[0]),
    ...(initial ?? {}),
  }));
  const [errors, setErrors] = useState<Partial<Record<keyof Form, string>>>({});
  /** Ошибки по строкам состава: индекс → текст. */
  const [rowErrors, setRowErrors] = useState<Record<number, string>>({});
  const [sending, setSending] = useState(false);
  const [toast, setToast] = useState<{ text: string; tone: ToastTone } | null>(null);
  const history = useClientStore('requests', loadRequests, NO_REQUESTS);

  // Черновик переживает перезагрузку: заполненный состав обидно терять.
  useEffect(() => {
    if (!canPersist) return;
    if (isBlank(form)) clearDraft(DRAFT_KEYS.teamRequest);
    else saveDraft(DRAFT_KEYS.teamRequest, form);
  }, [canPersist, form]);

  const showToast = (text: string, tone: ToastTone) => {
    setToast({ text, tone });
    window.setTimeout(() => setToast(null), tone === 'success' ? 6000 : 9000);
  };

  const set = <K extends keyof Form>(field: K, value: Form[K]) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    setErrors((prev) => ({ ...prev, [field]: undefined }));
  };

  const setPlayer = (index: number, patch: Partial<PlayerRow>) => {
    setForm((prev) => ({
      ...prev,
      players: prev.players.map((row, i) => (i === index ? { ...row, ...patch } : row)),
    }));
    setErrors((prev) => ({ ...prev, players: undefined }));
    setRowErrors((prev) => {
      if (!(index in prev)) return prev;
      const next = { ...prev };
      delete next[index];
      return next;
    });
  };

  const addPlayer = () => {
    setForm((prev) =>
      prev.players.length >= MAX_PLAYERS ? prev : { ...prev, players: [...prev.players, emptyRow()] },
    );
  };

  const removePlayer = (index: number) => {
    setForm((prev) => ({
      ...prev,
      players:
        prev.players.length > 1
          ? prev.players.filter((_, i) => i !== index)
          : [emptyRow()],
    }));
    setRowErrors({});
  };

  const validate = (): boolean => {
    const next: Partial<Record<keyof Form, string>> = {};
    if (form.teamName.trim().length < 2) next.teamName = 'Укажите название команды';
    if (form.captain.trim().length < 2) next.captain = 'Укажите имя капитана';
    if (!/^[+\d][\d\s()-]{6,}$/.test(form.phone.trim())) next.phone = 'Телефон в формате +7 777 123 45 67';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(form.email.trim())) next.email = 'Некорректный e-mail';
    const rows: Record<number, string> = {};
    const seen = new Map<string, number>();
    form.players.forEach((row, index) => {
      const name = row.name.trim();
      const number = row.number.trim();
      if (!name) {
        if (number || row.position) rows[index] = 'Укажите фамилию и имя';
        return;
      }
      if (name.length < 2) rows[index] = 'Слишком короткое имя';
      else if (number && !/^\d{1,2}$/.test(number)) rows[index] = 'Номер — от 0 до 99';
      else if (number && seen.has(number)) rows[index] = `Номер ${number} уже занят`;
      if (number) seen.set(number, index);
    });
    if (filled(form.players).length < MIN_PLAYERS) {
      next.players = `Нужно минимум ${MIN_PLAYERS} игроков`;
    } else if (rosterText(form.players).length > LIMITS.roster) {
      next.players = 'Состав получился слишком длинным — сократите имена или число игроков';
    }
    setErrors(next);
    setRowErrors(rows);
    return Object.keys(next).length === 0 && Object.keys(rows).length === 0;
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (sending || !validate()) return;

    setSending(true);
    const { players, ...rest } = form;
    const result = await submitApplication({ ...rest, roster: rosterText(players) });
    setSending(false);

    if (!result.ok) {
      showToast(result.error, 'error');
      return;
    }

    // Локальная копия нужна только для списка «мои заявки» в этом браузере.
    saveRequest(result.request);
    clearDraft(DRAFT_KEYS.teamRequest);
    setForm(blankForm(divisions[0]));
    setErrors({});
    setRowErrors({});
    showToast(
      result.stored === 'supabase'
        ? 'Заявка успешно отправлена! Администратор PBL свяжется с вами.'
        : 'Заявка сохранена локально: Supabase не настроен. Администратор PBL свяжется с вами.',
      'success',
    );
  };

  const fillDemo = () => {
    setForm({ ...DEMO, division: divisions[0] });
    setErrors({});
    setRowErrors({});
    showToast('Форма заполнена демонстрационными данными.', 'success');
  };

  const rosterCount = filled(form.players).length;

  return (
    <section id="request" className="mx-auto max-w-3xl scroll-mt-24">
      <SectionTitle
        title="Заявка команды"
        subtitle="Для капитанов: заявите команду на сезон — регистрация не нужна"
        action={
          SHOW_DEMO ? (
            <button type="button" onClick={fillDemo} className={btn.ghost}>
              ⚡ Заполнить демо-данными
            </button>
          ) : undefined
        }
      />

      <form onSubmit={submit} noValidate>
        <Card className="space-y-4 p-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block space-y-1.5">
              <span className={labelClass}>Название команды *</span>
              <input
                value={form.teamName}
                onChange={(event) => set('teamName', event.target.value)}
                maxLength={LIMITS.teamName}
                className={inputClass}
                placeholder="Например, Ertys Warriors"
              />
              {errors.teamName && <span className="block text-[11px] text-loss">{errors.teamName}</span>}
            </label>

            <label className="block space-y-1.5">
              <span className={labelClass}>Капитан *</span>
              <input
                value={form.captain}
                onChange={(event) => set('captain', event.target.value)}
                maxLength={LIMITS.captain}
                className={inputClass}
                placeholder="Фамилия и имя"
              />
              {errors.captain && <span className="block text-[11px] text-loss">{errors.captain}</span>}
            </label>

            <label className="block space-y-1.5">
              <span className={labelClass}>Телефон *</span>
              <input
                value={form.phone}
                onChange={(event) => set('phone', event.target.value)}
                maxLength={LIMITS.phone}
                className={inputClass}
                placeholder="+7 777 123 45 67"
                inputMode="tel"
              />
              {errors.phone && <span className="block text-[11px] text-loss">{errors.phone}</span>}
            </label>

            <label className="block space-y-1.5">
              <span className={labelClass}>E-mail *</span>
              <input
                value={form.email}
                onChange={(event) => set('email', event.target.value)}
                maxLength={LIMITS.email}
                className={inputClass}
                placeholder="team@mail.kz"
                inputMode="email"
              />
              {errors.email && <span className="block text-[11px] text-loss">{errors.email}</span>}
            </label>
          </div>

          <label className="block space-y-1.5">
            <span className={labelClass}>Дивизион</span>
            <select
              value={form.division}
              onChange={(event) => set('division', event.target.value)}
              className={inputClass}
            >
              {divisions.map((item) => (
                <option key={item} value={item}>{item}</option>
              ))}
            </select>
          </label>

          <fieldset className="space-y-2">
            <legend className={`${labelClass} mb-1.5`}>
              Состав * <span className="normal-case tracking-normal">· заполнено {rosterCount}, минимум {MIN_PLAYERS}</span>
            </legend>

            <div className="hidden grid-cols-[4rem_minmax(0,1fr)_12rem_2.5rem] gap-2 px-1 text-[10px] font-bold uppercase tracking-wider text-muted sm:grid">
              <span>Номер</span>
              <span>Фамилия и имя</span>
              <span>Позиция</span>
            </div>

            {form.players.map((row, index) => (
              <div key={index}>
                <div className="grid grid-cols-[4rem_minmax(0,1fr)_2.5rem] gap-2 sm:grid-cols-[4rem_minmax(0,1fr)_12rem_2.5rem]">
                  <input
                    value={row.number}
                    onChange={(event) => setPlayer(index, { number: event.target.value.replace(/\D/g, '').slice(0, 2) })}
                    className={`${inputClass} text-center font-mono`}
                    placeholder="№"
                    inputMode="numeric"
                    aria-label={`Номер игрока ${index + 1}`}
                  />
                  <input
                    value={row.name}
                    onChange={(event) => setPlayer(index, { name: event.target.value })}
                    maxLength={LIMITS.playerName}
                    className={`${inputClass} ${rowErrors[index] ? 'border-loss' : ''}`}
                    placeholder={`Игрок ${index + 1}`}
                    aria-label={`Фамилия и имя игрока ${index + 1}`}
                  />
                  <button
                    type="button"
                    onClick={() => removePlayer(index)}
                    title="Убрать игрока"
                    aria-label={`Убрать игрока ${index + 1}`}
                    className="flex items-center justify-center rounded-lg border border-line text-muted transition hover:border-loss hover:text-loss sm:order-last"
                  >
                    ×
                  </button>
                  <select
                    value={row.position}
                    onChange={(event) => setPlayer(index, { position: event.target.value })}
                    className={`${inputClass} col-span-2 col-start-2 sm:col-span-1 sm:col-start-auto ${row.position ? '' : 'text-muted'}`}
                    aria-label={`Позиция игрока ${index + 1}`}
                  >
                    <option value="">Позиция</option>
                    {POSITIONS.map((item) => (
                      <option key={item} value={item}>{item}</option>
                    ))}
                  </select>
                </div>
                {rowErrors[index] && (
                  <span className="mt-1 block pl-[4.5rem] text-[11px] text-loss">{rowErrors[index]}</span>
                )}
              </div>
            ))}

            {form.players.length < MAX_PLAYERS && (
              <button
                type="button"
                onClick={addPlayer}
                className="w-full rounded-lg border border-dashed border-line px-3 py-2.5 text-sm font-bold text-muted transition hover:border-accent hover:text-accent"
              >
                + Добавить игрока
              </button>
            )}
            {errors.players && <span className="block text-[11px] text-loss">{errors.players}</span>}
          </fieldset>

          <label className="block space-y-1.5">
            <span className={labelClass}>Комментарий</span>
            <textarea
              value={form.comment}
              onChange={(event) => set('comment', event.target.value)}
              maxLength={LIMITS.comment}
              rows={3}
              className={`${inputClass} resize-y`}
              placeholder="Удобные дни для игр, форма, спонсоры…"
            />
          </label>

          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={sending} className={btn.primary}>
              {sending ? 'Отправляем…' : 'Отправить заявку'}
            </button>
            <button
              type="button"
              onClick={() => {
                clearDraft(DRAFT_KEYS.teamRequest);
                setForm(blankForm(divisions[0]));
                setErrors({});
                setRowErrors({});
              }}
              className={btn.ghost}
            >
              Очистить
            </button>
          </div>

          <p className="text-[11px] text-muted">
            Отправляя заявку, вы соглашаетесь с регламентом лиги.{' '}
            {isSupabaseConfigured
              ? 'Заявка уходит администраторам лиги.'
              : 'Supabase не настроен — заявка сохранится только в этом браузере.'}
          </p>
        </Card>
      </form>

      {history.length > 0 && (
        <>
          <h2 className="mb-3 mt-8 text-lg font-black">Мои заявки</h2>
          <p className="mb-3 text-xs text-muted">
            Список заявок, отправленных из этого браузера.
          </p>
          <Card className="overflow-hidden">
            <ul className="divide-y divide-line">
              {history.map((item) => (
                <li key={item.id} className="px-4 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-bold">{item.teamName}</span>
                    <span className="rounded-md bg-accentsoft px-2 py-0.5 text-[11px] font-bold text-accent">
                      {item.status === 'accepted' ? 'Принята' : item.status === 'rejected' ? 'Отклонена' : 'На рассмотрении'}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-muted">
                    {item.division} · капитан {item.captain} · {item.phone} · {item.email} ·
                    отправлена {fmtDate(item.createdAt.slice(0, 10))}
                  </p>
                </li>
              ))}
            </ul>
          </Card>
        </>
      )}

      <p className="mt-6 text-center text-xs text-muted">
        Вопросы по участию — пишите на почту{' '}
        <a href={`mailto:${CONTACT_EMAIL}`} className="font-bold text-accent">
          {CONTACT_EMAIL}
        </a>
      </p>

      <Toast text={toast?.text ?? null} tone={toast?.tone} onClose={() => setToast(null)} />
    </section>
  );
}

export default function TeamRequestForm() {
  const hydrated = useHydrated();
  const draft = useClientStore(
    'request-draft',
    () => {
      const draft = loadDraft<Partial<Form> & { roster?: string }>(DRAFT_KEYS.teamRequest);
      return draft ? restoreDraft(draft) : null;
    },
    null,
  );

  return (
    <RequestForm
      key={hydrated ? 'restored' : 'initial'}
      initial={hydrated ? draft : null}
      canPersist={hydrated}
    />
  );
}
