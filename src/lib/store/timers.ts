// Starting and ending the day, timers, checks and habits, correcting recorded times, Postpone and Reschedule.
// Part of the store: these are methods of Planner (planner.svelte.ts), kept here by subject.

import { usualLength } from '../usual';
import * as A from '../actions';
import { unlockAudio } from '../alert';
import { timerOf } from '../../../shared/lww';
import { isHabit } from '../habits';
import { nextDay, prevDay, seriesCount } from '../repeat';
import { dayStats, isActive, worked, isOver } from '../schedule';
import { addDays, clockToDay, fT, hhmm, hm, minutesInto } from '../time';
import type { Day, Item, Series } from '../types';
import { SOMEDAY, untimed } from '../types';
import { ASK_FINISH_OVER, leftAtEnd, stoppedBy } from './base';
import type { Planner } from '../planner.svelte';

export const timersPart = {
  /** A check or a Start button was tapped before the day started: say to start it first. */
  askToStartDay(this: Planner, what: 'check' | 'timer'): void {
    // The Start my day button is only on Today's day view: elsewhere, say where it is.
    const first =
      this.screen.type === 'today' && this.view === 'day' ? 'Start your day first' : 'Start your day on Today first';
    const text = !this.isToday
      ? "This day hasn't started yet. Mark it done once it has."
      : what === 'check'
        ? `${first}, then mark it done.`
        : `${first}, then start the timer.`;
    this.nudge = { text, at: Date.now() };
    this.say(text);
  },

  /** Something on an ended day was tapped: say why nothing happens. */
  sayLocked(this: Planner): void {
    this.nudge = { text: this.lockedText, at: Date.now() };
    this.say(this.lockedText);
  },

  startDay(this: Planner): void {
    unlockAudio();
    if (this.whenCurrent('Today', this.dayTimers, () => this.startDay())) return;
    this.nudge = null;
    const n = this.n;
    const timed = (i: Item) => i.status === 'todo' && i.kind !== 'buffer' && !untimed(i.kind);
    const first = this.day.items.find((i) => timed(i) && i.kind === 'task') ?? this.day.items.find(timed);
    if (first) {
      this.alerted.delete(first.id);
      this.finishElsewhere();
    }
    this.update(
      // The day's hours first: what still fits before the wrap-up depends on them.
      (d) => A.startDay({ ...d, ...this.opening(d, n) }, n),
      first ? `${first.title} started` : 'Day started',
    );
    this.celebrate = { kind: 'start', at: n, first: first?.title ?? null };
    if (first) this.offerNotifications();
  },

  /**
   * "End my day". `move` is what to take to the next day: the unfinished one-off tasks and checks
   * picked in the wrap-up (true: all of them, false: none). The running task is finished, or with
   * `finish` false set aside with its time kept, and if it's among `move` what's left of it moves
   * on too; `finish` a time of day: finished then. A Boardo card's is always set aside.
   */
  async endDay(this: Planner, move: boolean | string[], finish: boolean | number = true): Promise<void> {
    if (this.whenCurrent('Today', this.dayTimers, () => void this.endDay(move, finish))) return;
    const key = this.viewKey,
      next = addDays(key, 1),
      n = this.n;
    let d = this.day;
    const ids = move === true ? d.items.filter((i) => leftAtEnd(i)).map((i) => i.id) : move || [];
    const copies: Item[] = [];
    const act = A.activeItem(d);
    if (act && finish === false && !act.card) {
      const res = ids.includes(act.id) ? A.moveOut(d, act.id, next, n) : null;
      if (res) {
        d = res.day;
        copies.push(res.copy);
      } else d = { ...d, items: d.items.map((i) => (i.id === act.id ? A.setAside(i, n) : i)) };
    }
    if (act && typeof finish === 'number' && !act.card) d = A.finish(d, act.id, Math.min(finish, n));
    d = A.endDay(d, n);
    for (const id of ids) {
      const it = d.items.find((i) => i.id === id);
      if (!it || !leftAtEnd(it)) continue;
      const res = A.moveOut(d, id, next, n);
      if (res) {
        d = res.day;
        copies.push(res.copy);
      }
    }
    this.sheet = null;
    this.put(d);
    this.celebrate = { kind: 'end', stats: dayStats(d, n), moved: copies.length };
    if (copies.length) {
      const next = await this.ensureDay(addDays(key, 1));
      this.put(copies.reduce((day, c) => A.addItem(day, c), next));
    }
    this.say(copies.length ? `Day ended; ${copies.length} moved to tomorrow` : 'Day ended');
    this.tick(); // past midnight, Today moves on to the new date
  },

  /**
   * The answer about a day nobody ended (leftDay): it ends at its last activity, what was left
   * running finished when its time was up (or `finish` false, set aside then), and `ids` move to
   * `to` (Today, or Someday).
   */
  async endLeftDay(this: Planner, key: string, ids: string[], to: string, finish = true): Promise<void> {
    const timers = () => JSON.stringify(this.days[key]?.items.map(timerOf));
    if (this.whenCurrent('That day', timers, () => void this.endLeftDay(key, ids, to, finish))) return;
    let d = this.days[key];
    if (!d || d.dayEnded != null) return;
    if (this.days[to]?.dayEnded != null) return this.sayLocked();
    const n = minutesInto(key, this.clock);
    const copies: Item[] = [];
    const act = A.activeItem(d);
    if (act) {
      const m = stoppedBy(d, act, n);
      const res =
        ids.includes(act.id) && !act.card
          ? A.moveOut(d, act.id, to, act.status === 'paused' ? act.pausedAt! : m)
          : null;
      if (res) {
        d = res.day;
        copies.push(res.copy);
      } else if (finish && !act.card && act.status === 'running') d = A.finish(d, act.id, m);
      else d = A.patchItem(d, act.id, A.setAside(act, m));
    }
    for (const id of ids) {
      const it = A.find(d, id);
      const res = it && leftAtEnd(it) ? A.moveOut(d, id, to, n) : null;
      if (!res) continue;
      d = res.day;
      copies.push(res.copy);
    }
    d = { ...d, dayEnded: Math.max(d.dayStarted!, ...d.items.map((i) => i.endedAt ?? 0)) };
    this.put(d);
    if (copies.length) {
      const target = await this.ensureDay(to);
      this.put(
        to === SOMEDAY
          ? { ...target, items: [...target.items, ...copies] }
          : copies.reduce((day, c) => A.addItem(day, c, minutesInto(to, this.clock)), target),
      );
    }
    const moved = to === SOMEDAY ? 'now with no day yet' : 'moved to today';
    this.say(copies.length ? `Day ended; ${copies.length} ${moved}` : 'Day ended');
  },

  /** The one change an ended day takes: opening it again. */
  reopenDay(this: Planner): void {
    this.put(A.reopenDay(this.day));
    this.say('Day reopened');
    this.tick();
  },

  /** Tick a check off, or untick it. Ticking waits for the day to start, like Start does. */
  toggleCheck(this: Planner, id: string): void {
    const it = this.item(id);
    if (!it || (it.status !== 'done' && this.waiting)) return;
    this.update((d) => A.toggleCheck(d, id, this.n), `${it.title} ${it.status === 'done' ? 'not done' : 'done'}`);
  },

  /**
   * Tap a habit: tick it, add one (`by` minutes for a time habit), or mark a slip. Like a check,
   * it waits for the day to start; taking a tick back never does.
   */
  tapHabit(this: Planner, id: string, by = 1): void {
    const it = this.item(id);
    if (!it || !isHabit(it)) return;
    const undo = it.habit.type === 'check' ? it.status === 'done' : it.habit.type === 'quit' && !!it.progress;
    if (this.waiting && !undo) return;
    const h = it.habit;
    if (h.type === 'amount' && (it.progress ?? 0) >= Math.max(1, h.target)) {
      this.nudge = {
        text: `${it.title} is done for today. Press and hold it to type a different number.`,
        at: Date.now(),
        quiet: true,
      };
      return;
    }
    const was = { progress: it.progress ?? 0, status: it.status, endedAt: it.endedAt };
    const said = this.habitSaid(id, by);
    this.update((d) => A.tapHabit(d, id, this.n, by), said);
    // A tap is easy to make by accident: say what it did, with a way back.
    this.nudge = {
      text: said,
      at: Date.now(),
      quiet: true,
      undo: () => {
        this.nudge = null;
        this.update((d) => A.restoreHabit(d, id, was), `${it.title}: undone`);
      },
    };
  },

  /** Set how much of an amount or time habit is done (minutes added by hand, for time). */
  setHabitProgress(this: Planner, id: string, value: number): void {
    const it = this.item(id);
    if (!it || !isHabit(it) || this.waiting) return;
    this.update((d) => A.setProgress(d, id, value, this.n), this.habitSaid(id, 0, value));
  },

  habitSaid(this: Planner, id: string, by: number, value?: number): string {
    const it = this.item(id);
    if (!it || !isHabit(it)) return '';
    const h = it.habit;
    if (h.type === 'check') return `${it.title} ${it.status === 'done' ? 'not done' : 'done'}`;
    if (h.type === 'quit') return it.progress ? `${it.title}: slip taken back` : `${it.title}: slip marked`;
    const v =
      value ??
      (h.type === 'amount' ? Math.min(Math.max(1, h.target), (it.progress ?? 0) + by) : (it.progress ?? 0) + by);
    if (h.type === 'time') return `${it.title}: ${v} min`;
    return `${it.title}: ${v} of ${h.target}${h.unit ? ' ' + h.unit : ''}`;
  },

  /** The welcome's answers become the defaults for new days. */
  completeOnboarding(this: Planner, o: { start: number; length: number; flex: boolean }): void {
    this.setSettings({
      defStart: o.start,
      dayLength: o.length,
      defWrap: o.start + o.length,
      flexStart: o.flex,
      onboarded: true,
    });
  },

  startItem(this: Planner, id: string): void {
    const it = this.item(id);
    if (!it || it.kind === 'buffer' || untimed(it.kind)) return;
    // Already under way: there's nothing to start again (that would wipe its time).
    if (it.status === 'paused') return this.resume(id);
    if (it.status !== 'todo') return;
    unlockAudio();
    if (this.whenTaskCurrent(id, () => this.startItem(id))) return;
    this.alerted.delete(id);
    this.confirm = null;
    this.nudge = null;
    this.finishElsewhere();
    const n = this.n;
    this.upNext = null;
    const was = this.day;
    // What gives way to it having used up its time may well be done rather than paused.
    const left = this.active && !this.active.card && worked(this.active, n) >= this.active.min ? this.active : null;
    const had = new Set(this.day.items.map((i) => i.id));
    this.update((d) => {
      if (d.dayStarted != null) return A.startItem(d, id, n);
      // This starts the day (Reschedule → Start now before Start my day): from the plan as shown,
      // with the day's hours set first, as Start my day does.
      return A.startItem({ ...this.planDay, ...this.opening(d, n) }, id, n);
    }, `${it.title} started`);
    const rest = this.day.items.find((i) => i.continued && !had.has(i.id));
    // (Work on a card has no place in the plan to go back to.)
    if (!it.card)
      this.undoable(
        left && rest ? `${left.title} was set aside.` : `${it.title} started`,
        [was],
        left && rest
          ? {
              label: 'It was done',
              on: () => {
                this.nudge = null;
                this.update((d) => A.doneInstead(d, left.id, rest.id), `${left.title} done`);
              },
            }
          : undefined,
      );
    this.offerNotifications();
  },

  /**
   * A day's hours once it starts at `n`. A flexible day runs its usual length from now. Any
   * other day keeps its planned length when it starts late, so its wrap-up moves later by as
   * much; starting early leaves the wrap-up where it was.
   */
  opening(this: Planner, d: Day, n: number): Partial<Day> {
    const s = this.settings;
    if (s.flexStart) return { dayStart: n, wrap: n + s.dayLength };
    const length = d.wrap > d.dayStart ? d.wrap - d.dayStart : s.dayLength;
    return { wrap: Math.max(d.wrap, n + length) };
  },

  /**
   * Today's tasks still to do follow the now line (schedule()); here the ones that no longer fit
   * before a fixed item or buffer go after it, and buffers get their times (A.letThrough()).
   * Not while a task is being dragged.
   */
  followNow(this: Planner): void {
    this.followedAt = this.clock;
    const d = this.days[this.today];
    if (!d || this.drag) return;
    const next = A.letThrough(d, minutesInto(this.today, this.clock));
    if (next !== d) this.put(next);
  },

  /**
   * Only one timer at a time across all days: one left running on another day is set aside with
   * its time kept, never marked done by starting something else (nor a Boardo card's part, which
   * only Done marks in Boardo).
   */
  finishElsewhere(this: Planner): void {
    const e = this.elsewhere;
    if (!e) return;
    const d = this.days[e.key];
    this.put(A.patchItem(d, e.it.id, A.setAside(e.it, stoppedBy(d, e.it, minutesInto(e.key, this.clock)))));
  },

  pause(this: Planner, id: string): void {
    const it = this.item(id);
    if (!it || this.whenTaskCurrent(id, () => this.pause(id))) return;
    const left = Math.max(0, (it.min - worked(it, this.n)) * 60);
    this.update(
      (d) => A.pause(d, id, this.n),
      it.card
        ? `${it.title} paused`
        : `${it.title} paused, ${Math.floor(left / 60)} minutes ${Math.floor(left % 60)} seconds left`,
    );
  },

  resume(this: Planner, id: string): void {
    unlockAudio();
    if (this.whenTaskCurrent(id, () => this.resume(id))) return;
    this.update((d) => A.resume(d, id, this.n), `${this.item(id)?.title} resumed`);
  },

  finish(this: Planner, id: string, ask = false): void {
    this.confirm = null;
    if (this.whenTaskCurrent(id, () => this.finish(id, ask))) return;
    const was = this.day;
    this.update((d) => A.finish(d, id, this.n), `${this.item(id)?.title} done`);
    // Asked when it was finished, that has its own way back.
    if (!ask) this.undoable(`${this.item(id)?.title} done`, [was]);
    // What's next, skipping what isn't due yet.
    const next = this.isToday
      ? this.day.items.find((i) => i.status === 'todo' && i.kind === 'task' && !i.card)
      : undefined;
    this.upNext = next ? { id: next.id, at: Date.now() } : null;
  },

  /**
   * The Done button: the timer stops there and then. Well over time, the task may have been
   * finished a while ago and Done tapped late, so it also asks when; the answer only corrects the
   * finish (see finishAt), and leaving it unanswered keeps "just now".
   */
  done(this: Planner, id: string): void {
    if (this.whenTaskCurrent(id, () => this.done(id))) return;
    const it = this.item(id);
    const ask = !!it && !it.card && isActive(it) && worked(it, this.n) - it.min >= ASK_FINISH_OVER;
    const up = this.timeUpAt(id);
    // Left running on a day that's over: when its time was up is far likelier than now.
    const stale = ask && up != null && isOver(this.day, this.n);
    this.finish(id, ask);
    if (stale) this.update((d) => A.retime(d, id, { end: up }, this.n, this.n));
    if (ask && this.item(id)?.status === 'done') this.arm('finish', id);
  },

  /** When an over-time task's time was up: where it would have ended without running over. */
  timeUpAt(this: Planner, id: string): number | null {
    const it = this.item(id);
    return it && it.startedAt != null && (isActive(it) || it.status === 'done')
      ? it.startedAt + it.pausedFor + it.min
      : null;
  },

  /** "Just now": as of the Done tap, which is what's recorded unless the day was over by then. */
  finishedNow(this: Planner, id: string): void {
    const at = this.confirm ? minutesInto(this.viewKey, this.confirm.at) : this.n;
    const it = this.item(id);
    if (it?.endedAt != null && Math.abs(it.endedAt - at) >= 1) this.finishAt(id, at);
    this.confirm = null;
  },

  /** Done was tapped by mistake: the timer goes on as if it hadn't been. */
  stillGoing(this: Planner, id: string): void {
    this.confirm = null;
    if (A.activeItem(this.day) || this.item(id)?.status !== 'done') return;
    if (this.whenTaskCurrent(id, () => this.stillGoing(id))) return;
    this.alerted.add(id);
    this.update(
      (d) => A.patchItem(d, id, { status: 'running', endedAt: null, pausedAt: null }),
      `${this.item(id)?.title} still going`,
    );
  },

  /** Done just now, but finished at `at`: the recorded finish moves back to it. */
  finishAt(this: Planner, id: string, at: number): void {
    this.confirm = null;
    if (this.whenTaskCurrent(id, () => this.finishAt(id, at))) return;
    this.update(
      (d) => A.retime(d, id, { end: at }, this.n, this.n),
      `${this.item(id)?.title} done at ${fT(at, this.settings.clock24)}`,
    );
  },

  /** How far a task's recorded start and finish can be moved (now is the limit). */
  timeBounds(this: Planner, id: string): { start: A.Range; end: A.Range | null } | null {
    return A.timeBounds(this.day, id, this.n, this.n);
  },

  /** "I actually started at 9:10" / "I finished at 9:50": correct a task's recorded times. */
  retime(this: Planner, id: string, t: { start?: number; end?: number }): void {
    this.update((d) => A.retime(d, id, t, this.n, this.n));
  },

  markDone(this: Planner, id: string, start: number, end: number): void {
    this.resched = null;
    const was = this.day;
    this.update((d) => A.markDone(d, id, start, end), `${this.item(id)?.title} marked done`);
    this.undoable(`${this.item(id)?.title} marked done`, [was]);
  },

  /** Done without its timer: a task still to come, logged as just finished (A.markDoneNow). */
  markDoneNow(this: Planner, id: string): void {
    if (this.waiting) return this.askToStartDay('check');
    if (this.whenTaskCurrent(id, () => this.markDoneNow(id))) return;
    this.resched = null;
    this.confirm = null;
    const was = this.day;
    this.update((d) => A.markDoneNow(d, id, this.n), `${this.item(id)?.title} marked done`);
    this.undoable(`${this.item(id)?.title} marked done`, [was]);
  },

  reopen(this: Planner, id: string): void {
    const had = new Set(this.day.items.map((i) => i.id));
    this.update((d) => A.reopen(d, id, this.n), `${this.item(id)?.title} reopened`);
    // Reopened from its sheet with time worked: the sheet follows the "continued" copy, the part
    // still to do.
    const copy = this.day.items.find((i) => !had.has(i.id));
    if (copy && this.sheet?.type === 'task' && this.sheet.id === id) this.sheet = { type: 'task', id: copy.id };
  },

  skip(this: Planner, id: string): void {
    this.resched = null;
    const it = this.item(id);
    // One of a repeat that ends: ask whether to add a day at the end or keep the end date.
    if (it?.status === 'todo' && this.limitedSeries(it) && !this.locked) return this.openSheet({ type: 'skip', id });
    const was = this.day;
    this.update((d) => A.skip(d, id), `${it?.title} skipped`);
    this.undoable(`${it?.title} skipped`, [was]);
  },

  /** The series of a task that repeats a number of times or until a date, if it has one. */
  limitedSeries(this: Planner, it: Item): Series | undefined {
    const s = it.seriesId ? this.series.find((x) => x.id === it.seriesId) : undefined;
    return s?.ends && s.until ? s : undefined;
  },

  /**
   * Skip one of a repeat that ends. 'extend': its last day moves on to the next one it has, so it
   * still comes up as many times; 'keep': the end date stays, so it's one time fewer.
   */
  async skipLimited(this: Planner, id: string, how: 'extend' | 'keep'): Promise<void> {
    const it = this.item(id);
    const s = it && this.limitedSeries(it);
    this.sheet = null;
    if (!it || !s || this.locked) return;
    const key = this.viewKey;
    this.update((d) => A.skip(d, id), `${it.title} skipped`);
    const skips = { ...s.skips, [key]: how };
    const until = how === 'extend' ? (nextDay({ ...s, skips }, s.until!) ?? s.until) : s.until;
    const next: Series = { ...s, skips, until };
    this.series = this.series.map((x) => (x.id === s.id ? next : x));
    await this.saveRecord('series', s.id, s, next);
    this.post({ t: 'series' });
    await this.propagate(next, s, s.id, key);
  },

  /** "2 of 6" for one of a repeat that ends, else null. Kept, since rows ask on every tick. */
  repeatCount(this: Planner, it: Item, key = this.viewKey): string | null {
    const s = this.limitedSeries(it);
    if (!s) return null;
    const k = `${s.id}|${s.repeat}|${s.from}|${s.until}|${s.prior ?? 0}|${JSON.stringify(s.skips ?? {})}|${key}`;
    let v = this.counts.get(k);
    if (v === undefined) {
      const c = seriesCount(s, key);
      v = c ? `${c.nth} of ${c.total}` : null;
      if (this.counts.size > 500) this.counts.clear();
      this.counts.set(k, v);
    }
    return v;
  },

  /** How long a repeating task usually takes, when that isn't what it's given (lib/usual.ts). */
  usual(this: Planner, it: Item): number | null {
    if (!it.seriesId || untimed(it.kind) || it.kind === 'buffer' || it.card) return null;
    const m = usualLength(this.dayAt, it.seriesId, this.today);
    return m != null && Math.abs(m - it.min) >= 5 ? m : null;
  },

  /** Restore a skipped item, or undo a move (removing the untouched copy from the other day). */
  async restore(this: Planner, id: string): Promise<void> {
    if (this.locked) return;
    const it = this.item(id);
    if (!it) return;
    const key = this.viewKey;
    if (it.status === 'postponed' && it.movedKey && it.movedId) {
      const target = await this.ensureDay(it.movedKey);
      const copy = A.find(target, it.movedId);
      if (copy && copy.status === 'todo') this.put(A.remove(target, it.movedId));
    }
    const d = this.days[key];
    if (d) this.put(A.restore(d, id));
    this.say(`${it.title} restored`);
    // Back from a skip that moved the series' last day on: it comes back, so the extra day goes.
    const s = it.status === 'skipped' ? this.limitedSeries(it) : undefined;
    const how = s?.skips?.[key];
    if (!s || !how) return;
    const { [key]: _, ...skips } = s.skips!;
    const until = how === 'extend' ? (prevDay({ ...s, skips }, s.until!) ?? s.until) : s.until;
    const next: Series = { ...s, until };
    if (Object.keys(skips).length) next.skips = skips;
    else delete next.skips;
    this.series = this.series.map((x) => (x.id === s.id ? next : x));
    await this.saveRecord('series', s.id, s, next);
    this.post({ t: 'series' });
    await this.propagate(next, s, s.id, key);
  },

  async postpone(this: Planner, id: string, where: 'later' | 'tomorrow' | 'someday'): Promise<void> {
    if (this.locked) return;
    const it = this.item(id);
    if (!it) return;
    this.confirm = null;
    if (isActive(it) && this.whenTaskCurrent(id, () => void this.postpone(id, where))) return;
    if (where === 'tomorrow') return this.moveToDay(id, addDays(this.today, 1), `${it.title} moved to tomorrow`);
    if (where === 'someday') return this.moveToDay(id, SOMEDAY);
    // A timer left running on an earlier day: "later today" means today, not that day.
    if (this.viewKey !== this.today && isActive(it))
      return this.moveToDay(id, this.today, `${it.title} moved to later today`);
    const was = this.day;
    this.update((d) => A.postponeLater(d, id, this.n), `${it.title} moved to later today`);
    this.undoable(`${it.title} moved to later today`, [was]);
  },

  openResched(this: Planner, id: string): void {
    let t = Math.ceil((this.n + 60) / 15) * 15;
    if (t > 1425) t = 1425;
    this.resched = { id, time: hhmm(t), date: addDays(this.today, 1) };
    this.confirm = null;
  },

  reschedNow(this: Planner, id: string): void {
    if (this.locked) return;
    const it = this.item(id);
    if (!it) return;
    const res = A.reschedNow(this.day, id);
    this.resched = null;
    this.put(res.day);
    if (res.start) this.startItem(id);
    else this.say(`${it.title} is up next`);
  },

  reschedLater(this: Planner, id: string): void {
    const it = this.item(id);
    if (!it || !this.resched) return;
    const tm = Math.max(clockToDay(hm(this.resched.time), Math.max(this.day.wrap, this.n)), this.n);
    this.resched = null;
    this.update(
      (d) => A.reschedLater(d, id, tm, this.n),
      `${it.title} moved to around ${fT(tm, this.settings.clock24)}`,
    );
  },

  async moveToDay(this: Planner, id: string, key: string, msg?: string): Promise<void> {
    if (this.locked) return;
    if (!key || key === this.viewKey) return;
    const src = this.viewKey;
    const res = A.moveOut(this.day, id, key, this.n);
    if (!res) return;
    this.resched = null;
    this.confirm = null;
    const from = this.day;
    this.put(res.day);
    const target = await this.ensureDay(key);
    // Someday has no times: a fixed time keeps its time but isn't placed by it.
    if (key === SOMEDAY) this.put({ ...target, items: [...target.items, res.copy] });
    else this.put(A.addItem(target, res.copy, minutesInto(key, this.clock)));
    if (this.viewKey !== src) return;
    const said =
      msg ??
      (key === SOMEDAY ? `${res.copy.title} has no day yet` : `${res.copy.title} moved to ${this.dayWords(key)}`);
    this.undoable(said, [from, target]);
    this.say(said);
  },
};

export type TimersPart = typeof timersPart;
