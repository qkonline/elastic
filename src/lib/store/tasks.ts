// Adding and editing tasks, repeats (series and the days they reach), Someday, dragging, the day's hours.
// Part of the store: these are methods of Planner (planner.svelte.ts), kept here by subject.

import * as A from '../actions';
import * as db from '../db';
import {
  type Ends,
  endsOf,
  limitsOf,
  orderAt,
  orderNextTo,
  placeBySeries,
  seriesFromItem,
  syncSeriesInto,
  timesUpTo,
  withEnds,
  withoutSeries,
} from '../repeat';
import { sampleItems } from '../sample';
import { addDays, minutesInto } from '../time';
import type { Day, Habit, Hue, Item, Kind, Series } from '../types';
import { isDayKey, MY_TASKS, SOMEDAY, untimed } from '../types';
import { type TaskForm, type Sheet, SERIES_DELAY, SERIES_FIELDS } from './base';
import type { Planner } from '../planner.svelte';

export const tasksPart = {
  addTask(
    this: Planner,
    o: {
      title: string;
      min: number;
      kind: Kind;
      hue: Hue;
      fixedAt: number | null;
      repeat?: string;
      ends?: Ends;
      habit?: Habit;
      /** Another day's key, or SOMEDAY (no day yet), rather than the day on screen. */
      on?: string;
      /** More to add: New task stays open. */
      more?: boolean;
      /** Its list, and whether its colour follows the list's. */
      listId?: string;
      listHue?: boolean;
    },
  ): Promise<void> {
    const { repeat: asked, habit, ends, on, more, listId, listHue, ...fields } = o;
    // A habit always repeats: on its days, or every day for one due a number of times a week.
    const repeat =
      o.kind === 'habit' ? (habit?.per === 'day' && asked && asked !== 'Once' ? asked : 'Every day') : asked;
    const it = A.newItem({
      ...fields,
      min: untimed(o.kind) ? 0 : o.min,
      fixedAt: o.kind === 'fixed' ? o.fixedAt : null,
      ...(o.kind === 'habit' && habit ? { habit, progress: 0 } : {}),
      ...(listId && listId !== MY_TASKS ? { listId } : {}),
      ...(listHue ? { listHue: true } : {}),
    });
    if (!more) this.sheet = null;
    if (on && on !== this.viewKey && o.kind !== 'habit') return this.addOnDay(on, it, repeat, ends ?? null);
    this.update((d) => A.addItem(d, it, this.n), `Added ${it.title}`);
    // A repeating task becomes a series straight away, like choosing a repeat in the task sheet.
    return repeat && repeat !== 'Once' ? this.setRepeat(it.id, repeat, ends ?? null) : Promise.resolve();
  },

  /** New task for another day than the one on screen, or for Someday (which never repeats). */
  async addOnDay(this: Planner, key: string, it: Item, repeat: string | undefined, ends: Ends): Promise<void> {
    const d = await this.ensureDay(key);
    if (d.dayEnded != null) return this.sayLocked();
    if (key === SOMEDAY) {
      this.put({ ...d, items: [...d.items, it] });
      return this.say(`Added ${it.title} to ${this.listOf(it).name}, with no day yet`);
    }
    this.put(A.addItem(d, it, minutesInto(key, this.clock)));
    this.say(`Added ${it.title} to ${this.dayWords(key)}`);
    if (repeat && repeat !== 'Once') await this.setRepeat(it.id, repeat, ends, key);
  },

  /**
   * Plan a task from Someday on a day: at the end of it, or (dragged onto the plan) in front of
   * the task `before` (null: at the end). A fixed time goes where its time falls.
   */
  async planSomeday(this: Planner, id: string, key: string, before?: string | null): Promise<void> {
    const it = A.find(this.somedayDay, id);
    if (!it || !isDayKey(key)) return;
    const d = await this.ensureDay(key);
    if (d.dayEnded != null) return this.sayLocked();
    if (this.sheet?.type === 'someday' && this.sheet.id === id) this.sheet = null;
    this.confirm = null;
    this.put(A.remove(this.somedayDay, id));
    const n = minutesInto(key, this.clock);
    const day = this.days[key] ?? d;
    const at = before && it.kind !== 'fixed' && A.find(day, before);
    this.put(
      at ? { ...day, items: day.items.flatMap((x) => (x.id === before ? [it, x] : [x])) } : A.addItem(day, it, n),
    );
    this.say(`${it.title} planned for ${this.dayWords(key)}`);
  },

  /** Edit fields. Series fields on a repeating item also flow to later days not yet started. */
  edit(this: Planner, id: string, patch: Partial<Item>): void {
    const it = this.item(id);
    if (!it) return;
    // A new time puts a fixed item where that time falls in the plan (Someday has no times).
    const key = this.keyOf(id);
    this.updateOn(key, (d) => {
      const next = A.patchItem(d, id, patch);
      return 'fixedAt' in patch && key !== SOMEDAY ? A.placeFixed(next, id, this.n) : next;
    });
    if (it.seriesId && Object.keys(patch).some((k) => SERIES_FIELDS.includes(k as keyof Item)))
      this.queueSeriesSync(it.seriesId, this.viewKey);
  },

  /**
   * Save the task sheet's Edit form: every changed field in one change, then the repeat (which
   * may start or end a series). Turning a check into a timed task puts it back to do; turning a
   * task into a check keeps it done if it was.
   */
  async saveTask(this: Planner, id: string, form: TaskForm): Promise<void> {
    if (this.lockedFor(id)) return;
    const it = this.item(id);
    if (!it) return;
    const key = this.keyOf(id);
    const title = form.title.trim() || 'Untitled';
    const f = { ...form, title };
    const patch: Partial<Item> = {};
    const keys = ['title', 'kind', 'min', 'hue', 'fixedAt', 'note', 'subtasks', 'goalId', 'habitId', 'icon'] as const;
    for (const k of keys)
      if (JSON.stringify(f[k] ?? null) !== JSON.stringify(it[k] ?? null)) Object.assign(patch, { [k]: f[k] });
    // Its list (none = My tasks) and whether it follows the list's colour.
    const listId = f.listId && f.listId !== MY_TASKS ? f.listId : null;
    if ('listId' in f && listId !== (it.listId || null)) patch.listId = listId;
    if ('listHue' in f && !!f.listHue !== !!it.listHue) patch.listHue = !!f.listHue;
    if ('kind' in patch && f.kind === 'check') Object.assign(patch, { status: it.status === 'done' ? 'done' : 'todo' });
    else if ('kind' in patch && it.kind === 'check') Object.assign(patch, { status: 'todo', endedAt: null });
    if (Object.keys(patch).length) {
      this.updateOn(
        key,
        (d) => {
          const next = A.patchItem(d, id, patch);
          return ('fixedAt' in patch || 'kind' in patch) && key !== SOMEDAY ? A.placeFixed(next, id, this.n) : next;
        },
        `Updated ${title}`,
      );
      if (it.seriesId) this.queueSeriesSync(it.seriesId, this.viewKey);
    }
    const series = it.seriesId ? this.series.find((x) => x.id === it.seriesId) : undefined;
    const endsChanged = f.repeat !== 'Once' && JSON.stringify(f.ends ?? null) !== JSON.stringify(endsOf(series));
    if (key !== SOMEDAY && (f.repeat !== it.repeat || endsChanged)) await this.setRepeat(id, f.repeat, f.ends ?? null);
  },

  setKind(this: Planner, id: string, k: Kind): void {
    const it = this.item(id);
    this.update((d) => A.placeFixed(A.setKind(d, id, k), id, this.n));
    if (it?.seriesId) this.queueSeriesSync(it.seriesId, this.viewKey);
  },

  move(this: Planner, id: string, dir: -1 | 1): void {
    const it = this.item(id);
    if (!it) return;
    const place = this.placeOf(id)!;
    if (place.nth + dir < 1 || place.nth + dir > place.of) return;
    this.update((d) => A.move(d, id, dir), `Moved ${it.title} to ${place.nth + dir} of ${place.of}`);
  },

  /** Where an entry is among those it's listed with: the timeline's, or the checklist's. */
  placeOf(this: Planner, id: string): { nth: number; of: number } | null {
    const it = this.item(id);
    if (!it) return null;
    const list = this.day.items.filter((i) => A.listedWith(i, it));
    return { nth: list.findIndex((i) => i.id === id) + 1, of: list.length };
  },

  remove(this: Planner, id: string): void {
    const it = this.item(id);
    if (this.sheet?.type === 'task' && this.sheet.id === id) this.sheet = null;
    if (this.sheet?.type === 'someday' && this.sheet.id === id) this.sheet = null;
    this.confirm = null;
    const key = this.keyOf(id);
    const was = this.days[key];
    this.updateOn(key, (d) => A.remove(d, id), it ? `Deleted ${it.title}` : undefined);
    if (it && was) this.undoable(`Deleted ${it.title}`, [was]);
  },

  /** Delete a repeating task from this day and every later day: its series ends the day before. */
  async removeWithLater(this: Planner, id: string): Promise<void> {
    if (this.locked) return;
    const it = this.item(id);
    const s = it?.seriesId ? this.series.find((x) => x.id === it.seriesId) : undefined;
    this.remove(id);
    if (!it || !s) return;
    const key = this.viewKey;
    this.say(`Deleted ${it.title} from later days too`);
    this.cancelSeriesSync(s.id);
    const before = addDays(key, -1);
    const ended = { ...s, until: s.until != null && s.until < before ? s.until : before, ends: null };
    this.series = this.series.map((x) => (x.id === s.id ? ended : x));
    await this.saveRecord('series', s.id, s, ended);
    this.post({ t: 'series' });
    for (const d of await this.laterDays(key)) {
      const without = withoutSeries(d, s.id);
      if (without !== d) this.put(without);
    }
    this.rebuildUnstored();
  },

  toggleSub(this: Planner, id: string, sid: string): void {
    const it = this.item(id);
    if (!it) return;
    this.edit(id, { subtasks: it.subtasks.map((y) => (y.id === sid ? { ...y, d: !y.d } : y)) });
  },

  // Steps added from the task sheet without going through Edit task (several at once when pasted).
  addSubs(this: Planner, id: string, ts: string[]): void {
    const it = this.item(id);
    const add = ts.map((t) => t.trim()).filter(Boolean);
    if (!it || !add.length || this.lockedFor(id)) return;
    this.edit(id, { subtasks: [...it.subtasks, ...add.map((t) => ({ id: A.uid(), t, d: false }))] });
    if (it.seriesId) this.queueSeriesSync(it.seriesId, this.viewKey);
    if (add.length > 1) this.say(`Added ${add.length} subtasks`);
  },

  /** Subtasks changed in the task view (renamed, removed, moved): saved at once, like a tick. */
  setSubs(this: Planner, id: string, subtasks: Item['subtasks'], said: string): void {
    const it = this.item(id);
    if (!it || this.lockedFor(id)) return;
    this.edit(id, { subtasks });
    if (it.seriesId) this.queueSeriesSync(it.seriesId, this.viewKey);
    this.say(said);
  },

  /**
   * Make a task repeat, change how, or stop it ('Once'), with how it ends (`ends`: after a number
   * of times, on a date, or never). A changed rule counts from today on (`from` moves, with the
   * times already gone by kept in `prior`), so "every 2 weeks" starts from the next one.
   */
  async setRepeat(this: Planner, id: string, repeat: string, ends: Ends = null, key = this.viewKey): Promise<void> {
    const day = key === this.viewKey ? this.day : this.days[key];
    if (!day || day.dayEnded != null || !isDayKey(key)) return;
    const it = A.find(day, id);
    if (!it) return;
    if (repeat === 'Once') return it.repeat === 'Once' ? undefined : this.stopRepeating(id);
    const old = it.seriesId ? this.series.find((x) => x.id === it.seriesId) : undefined;
    if (it.seriesId && !old) {
      if (it.repeat !== repeat) this.updateOn(key, (d) => A.patchItem(d, id, { repeat }));
      return;
    }
    if (old) {
      let next: Series = { ...old, repeat };
      if (repeat !== old.repeat && it.kind !== 'habit') {
        const from = old.from > this.today ? old.from : this.today;
        const gone = old.ends ? timesUpTo(old, addDays(from, -1)) : 0;
        const skips = Object.fromEntries(Object.entries(old.skips ?? {}).filter(([k]) => k >= from));
        next = { ...next, from, prior: gone || undefined, skips };
      }
      next = withEnds(next, ends);
      if (!next.prior) delete next.prior;
      if (!next.skips || !Object.keys(next.skips).length) delete next.skips;
      this.series = this.series.map((x) => (x.id === old.id ? next : x));
      if (it.repeat !== repeat) this.updateOn(key, (d) => A.patchItem(d, id, { repeat }));
      await this.saveRecord('series', old.id, old, next);
      this.post({ t: 'series' });
      await this.propagate(next, old, old.id, key);
      return;
    }
    let s = seriesFromItem({ ...it, repeat }, key, A.uid(), orderAt(this.series, day.items, id));
    if (ends) s = withEnds(s, ends);
    this.series = [...this.series, s];
    this.updateOn(key, (d) => A.patchItem(d, id, { repeat, seriesId: s.id }));
    await this.saveRecord('series', s.id, null, s);
    this.post({ t: 'series' });
    await this.propagate(s, null, s.id, key);
  },

  async stopRepeating(this: Planner, id: string): Promise<void> {
    if (this.locked) return;
    const it = this.item(id);
    if (!it) return;
    const key = this.viewKey;
    const sid = it.seriesId;
    this.update((d) => A.patchItem(d, id, { repeat: 'Once', seriesId: null }), `${it.title} no longer repeats`);
    if (!sid) return;
    this.cancelSeriesSync(sid);
    const s = this.series.find((x) => x.id === sid);
    if (!s) return;
    const ended = { ...s, until: key, ends: null };
    this.series = this.series.map((x) => (x.id === sid ? ended : x));
    await this.saveRecord('series', sid, s, ended);
    this.post({ t: 'series' });
    await this.propagate(ended, s, sid, key);
  },

  /** Series edits are batched: typing a title shouldn't rewrite every later day per keystroke. */
  queueSeriesSync(this: Planner, sid: string, key: string): void {
    this.cancelSeriesSync(sid);
    this.seriesTimers.set(
      sid,
      setTimeout(() => {
        this.seriesTimers.delete(sid);
        void this.syncSeries(sid, key);
      }, SERIES_DELAY),
    );
  },

  cancelSeriesSync(this: Planner, sid: string): void {
    const t = this.seriesTimers.get(sid);
    if (t) clearTimeout(t);
    this.seriesTimers.delete(sid);
  },

  /** Copy the edited item (on day `key`) back into its series and push the change to later days. */
  async syncSeries(this: Planner, sid: string, key: string): Promise<void> {
    const it = this.days[key]?.items.find((i) => i.seriesId === sid);
    const old = this.series.find((x) => x.id === sid);
    if (!it || !old) return;
    const s: Series = { ...seriesFromItem(it, old.from, sid, old.order), until: old.until, ...limitsOf(old) };
    this.series = this.series.map((x) => (x.id === sid ? s : x));
    await this.saveRecord('series', sid, old, s);
    this.post({ t: 'series' });
    await this.propagate(s, old, sid, key);
  },

  /**
   * Apply a series change (`prev` → `next`) to the other stored days not yet started, from today
   * on: earlier ones as well as later ones, so editing next Saturday's copy also changes the
   * copies on the days before it. Past days are never touched.
   */
  async propagate(this: Planner, next: Series, prev: Series | null, sid: string, key: string): Promise<void> {
    for (const d of await this.openDays(key)) {
      const synced = syncSeriesInto(d, next, prev, sid);
      if (synced !== d) this.put(synced);
    }
    this.rebuildUnstored();
  },

  /** Stored days after `key` (never past days) that haven't been started. */
  async laterDays(this: Planner, key: string): Promise<Day[]> {
    const after = addDays(key, 1);
    return this.unstartedFrom(after > this.today ? after : this.today);
  },

  /** Stored days from today on, other than `key`, that haven't been started. */
  async openDays(this: Planner, key: string): Promise<Day[]> {
    return (await this.unstartedFrom(this.today)).filter((d) => d.key !== key);
  },

  async unstartedFrom(this: Planner, from: string): Promise<Day[]> {
    await this.flush();
    const days = new Map((await db.getDays(from, '9999-12-31')).map((d) => [d.key, d]));
    // Include stored days held in memory, and prefer them: they're never older than the database.
    for (const [k, d] of Object.entries(this.days)) if (k >= from && this.stored.has(k)) days.set(k, d);
    return [...days.values()].filter((d) => d.dayStarted == null && isDayKey(d.key));
  },

  /**
   * After a repeating task is dragged past another repeating task, ask whether later days should
   * have it that way round too (`anchor` is the one it now sits before, or after). Not asked
   * when they already do, or on past days.
   */
  reorderQuestion(this: Planner, id: string, dir: 'up' | 'down'): Sheet | null {
    const it = this.item(id);
    const mine = it?.seriesId ? this.series.find((x) => x.id === it.seriesId) : undefined;
    if (!it || !mine || this.viewKey < this.today) return null;
    const live = (x: Item) =>
      !!x.seriesId &&
      x.seriesId !== mine.id &&
      this.series.some((y) => y.id === x.seriesId && (y.until == null || y.until >= this.viewKey));
    const items = this.day.items;
    const i = items.findIndex((x) => x.id === id);
    const next = dir === 'up' ? items.slice(i + 1).find(live) : items.slice(0, i).reverse().find(live);
    const other = next && this.series.find((y) => y.id === next.seriesId);
    if (!other || (dir === 'up' ? mine.order < other.order : mine.order > other.order)) return null;
    return { type: 'reorder', id, anchor: other.id, dir };
  },

  /** "Later days too": move the repeating task on later days the way it was just moved here. */
  async reorderLaterDays(this: Planner): Promise<void> {
    const q = this.sheet;
    if (q?.type !== 'reorder') return;
    this.sheet = null;
    const it = this.item(q.id);
    const s = it?.seriesId ? this.series.find((x) => x.id === it.seriesId) : undefined;
    if (!it || !s) return;
    const next = { ...s, order: orderNextTo(this.series, s.id, q.anchor, q.dir === 'up' ? 'before' : 'after') };
    this.series = this.series.map((x) => (x.id === s.id ? next : x));
    await this.saveRecord('series', s.id, s, next);
    this.post({ t: 'series' });
    for (const d of await this.laterDays(this.viewKey)) {
      const placed = placeBySeries(d, s.id, this.series);
      if (placed !== d) this.put(placed);
    }
    this.rebuildUnstored();
    this.say(`${it.title} moved on later days too`);
  },

  dragMove(this: Planner, dy: number, over: number): void {
    if (this.drag && (this.drag.dy !== dy || this.drag.over !== over)) this.drag = { ...this.drag, dy, over };
  },

  commitDrag(this: Planner): void {
    if (this.locked) {
      this.drag = null;
      return;
    }
    const d = this.drag;
    this.drag = null;
    if (!d || d.over == null) return;
    const it = this.item(d.id);
    const from = this.day.items.findIndex((i) => i.id === d.id);
    let to = d.over;
    if (to > from) to--;
    if (to === from) return;
    const was = this.day;
    this.update((day) => A.reorder(day, d.id, d.over!), it ? `Moved ${it.title} to position ${to + 1}` : undefined);
    // Only a drag asks about later days; starting a timer or rescheduling changes this day alone.
    const ask = this.reorderQuestion(d.id, to > from ? 'down' : 'up');
    if (ask) this.sheet = ask;
    else if (it) this.undoable(`Moved ${it.title}`, [was]);
  },

  /**
   * The day hours sheet: where the plan begins and the wrap-up, or once the day is under way,
   * when it really started (`started`) and the wrap-up. A flexible day's plan begins when it
   * started.
   */
  saveHours(this: Planner, start: number, wrap: number, started?: number): void {
    this.sheet = null;
    this.update((d) => {
      if (started == null || d.dayStarted == null) return { ...d, dayStart: start, wrap };
      const next = A.retimeDay(d, started, this.n);
      return { ...next, wrap, ...(this.settings.flexStart ? { dayStart: next.dayStarted! } : {}) };
    }, 'Day hours saved');
  },

  /** The earliest and latest the day can be said to have started. */
  dayStartBounds(this: Planner): A.Range | null {
    return A.dayStartBounds(this.day, this.n);
  },

  clearDay(this: Planner): void {
    this.confirm = null;
    const was = this.day;
    this.update((d) => A.clearDay(d), 'Day cleared');
    this.undoable('Day cleared', [was]);
  },

  /** Replace the viewed day with the sample, planned from now (today) or the day's start. */
  loadSample(this: Planner): void {
    this.confirm = null;
    this.sheet = null;
    const d = this.day;
    const start = this.isToday ? Math.max(d.dayStart, Math.ceil(this.n / 15) * 15) : d.dayStart;
    this.put({
      ...d,
      dayStart: start,
      dayStarted: null,
      items: sampleItems(start),
    });
    this.say('Sample day loaded');
  },
};

export type TasksPart = typeof tasksPart;
