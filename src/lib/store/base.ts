// The store's types, constants and small helpers, shared by planner.svelte.ts and its parts.

import { type Ends } from '../repeat';
import { type DayStats, isOver } from '../schedule';
import type { Day, Habit, Hue, Item, Kind, Settings } from '../types';
import { DEFAULT_SETTINGS } from '../types';

/** The full-screen moment after Start my day or End my day. */
export type Celebration =
  { kind: 'start'; at: number; first: string | null } | { kind: 'end'; stats: DayStats; moved: number };

/** What fills the page: the plan (Today), or one of the screens the bottom bar and Settings open. */
export type Screen =
  | { type: 'today' }
  | { type: 'habits' }
  | { type: 'lists' }
  | { type: 'goals'; quarter?: string }
  | { type: 'review'; id?: string }
  | { type: 'settings' };
/** What the task sheet's Edit form saves. */
export type TaskForm = Pick<
  Item,
  | 'title'
  | 'kind'
  | 'min'
  | 'hue'
  | 'fixedAt'
  | 'repeat'
  | 'note'
  | 'subtasks'
  | 'goalId'
  | 'habitId'
  | 'icon'
  | 'listId'
  | 'listHue'
> & { ends?: Ends };
/** What opens over the page. */
export type Sheet =
  | { type: 'task'; id: string }
  | { type: 'hours' }
  | {
      type: 'add';
      at?: number;
      kind?: Kind;
      min?: number;
      someday?: boolean;
      listId?: string;
      preset?: { title: string; hue: Hue; habit: Habit };
    }
  | { type: 'install' }
  | { type: 'wrapup' }
  | { type: 'account' }
  | { type: 'reorder'; id: string; anchor: string; dir: 'up' | 'down' }
  | { type: 'skip'; id: string }
  | { type: 'card'; id: string }
  /** A task with no day yet. */
  | { type: 'someday'; id: string };
export type ConfirmType =
  | 'postpone'
  | 'delete'
  | 'clear'
  | 'erase'
  | 'sample'
  | 'finish'
  | 'bringback'
  | 'signout'
  | 'others'
  | 'unaccount'
  | 'goal'
  | 'list'
  | 'passkey';
/** Running this far over before Done asks when it was really finished (minutes). */
export const ASK_FINISH_OVER = 5;
export interface Confirm {
  type: ConfirmType;
  id: string;
  at: number;
}
export interface Resched {
  id: string;
  time: string;
  date: string;
}
export interface Drag {
  id: string;
  /** Index the task would be dropped before (null until the finger has moved). */
  over: number | null;
  /** How far the lifted task has moved from its place, along the drag (px). */
  dy: number;
  /** Size of the lifted task's row along the drag: the gap the other rows open for it (px). */
  h: number;
}

export const CONFIRM_MS = 10_000;
/**
 * Confirms that wait for an answer rather than going after CONFIRM_MS: Clear this day, and the
 * choices that aren't a risk (Postpone's where, Done's when): a countdown there only hurries them.
 */
export const UNTIMED_CONFIRMS: ConfirmType[] = ['clear', 'postpone', 'finish'];
/** How long the "start your day first" message stays up. */
export const NUDGE_MS = 6000;
/** How long what's up next is offered after a task is done. */
export const UP_NEXT_MS = 10 * 60_000;
/** How long a timer tap waits for this device to catch up with the account before going ahead. */
export const CATCH_UP_MS = 5000;
export const CATCHING_UP = 'Catching up with your other devices…';
export const SAVE_DELAY = 250;
export const SERIES_DELAY = 500;
/** A card finished here this long ago has surely reached Boardo, from any device. */
export const BOARDO_HEARD_MS = 2 * 60_000;
/** Ask for a newer build on coming back to the app (at most this often), and while it stays open. */
export const UPDATE_ON_RETURN_MS = 60 * 60_000;
export const UPDATE_EVERY_MS = 24 * 3600_000;
/** How far back to look for a timer left running on an earlier day. */
export const RECENT_DAYS = 7;
export const THEME_KEY = 'elastic-day:theme';
export const VIEW_KEY = 'elastic-day:view';
/** Day, week or month on screen. Remembered on this device. */
export type View = 'day' | 'week' | 'month';

export function readView(): View {
  try {
    const v = localStorage.getItem(VIEW_KEY);
    if (v === 'week' || v === 'month') return v;
  } catch {
    /* storage blocked */
  }
  return 'day';
}

export type Msg =
  | { t: 'days'; keys: string[] }
  | { t: 'settings' }
  | { t: 'series' }
  | { t: 'goals' }
  | { t: 'reviews' }
  | { t: 'lists' }
  | { t: 'all' }
  | { t: 'account' };
/** How often to check whether the alerts the account sends have changed. */
export const ALERTS_EVERY_MS = 5000;

export function readThemeMirror(): Settings['themePref'] {
  try {
    const v = localStorage.getItem(THEME_KEY);
    if (v === 'light' || v === 'dark' || v === 'match') return v;
  } catch {
    /* storage blocked */
  }
  return DEFAULT_SETTINGS.themePref;
}

export const SERIES_FIELDS: (keyof Item)[] = [
  'title',
  'min',
  'kind',
  'hue',
  'fixedAt',
  'note',
  'repeat',
  'habit',
  'habitId',
  'goalId',
  'icon',
  'listId',
  'listHue',
];
/** How far back stored days are kept at hand for habit streaks and history. */
export const PAST_DAYS = 400;

/**
 * This device's stored settings, filled in. Settings saved before day length existed get it from
 * their hours. Ones saved before the welcome, or that came from the account onto a device with
 * none of its own, have no `onboarded`: the person has used Elastic, so no welcome.
 */
export function stored(s: Partial<Settings>): Settings {
  const out = { ...DEFAULT_SETTINGS, ...s };
  if (s.dayLength == null) out.dayLength = Math.max(60, out.defWrap - out.defStart);
  if (s.onboarded == null) out.onboarded = true;
  return out;
}

/** Unfinished at the end of the day and not coming back by itself: one-off tasks and checks. */
export const leftAtEnd = (i: Item): boolean => i.status === 'todo' && i.kind !== 'buffer' && i.repeat === 'Once';

/**
 * When a timer being stopped now counts to: now, or on a day that's over, when its time was up (a
 * Boardo card's has none: the day's planned end).
 */
export function stoppedBy(d: Day, it: Item, n: number): number {
  if (!isOver(d, n)) return n;
  const up = it.card ? Math.max(it.startedAt! + it.pausedFor, d.wrap) : it.startedAt! + it.pausedFor + it.min;
  return Math.min(n, up);
}
