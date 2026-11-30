// Saving, other tabs and the account: what changed goes out, what comes in is loaded, and timer taps wait to catch up.
// Part of the store: these are methods of Planner (planner.svelte.ts), kept here by subject.

import * as A from '../actions';
import { normalizeDay } from '../backup';
import { diff, fromPaths, type Kind as RecordKind, merge, stamp, timerOf } from '../../../shared/lww';
import * as db from '../db';
import { orderSeries } from '../repeat';
import { isActive } from '../schedule';
import { addDays } from '../time';
import type { Day, Item } from '../types';
import { DEFAULT_SETTINGS, sharedSettings, SOMEDAY } from '../types';
import { CATCH_UP_MS, CATCHING_UP, RECENT_DAYS, type Msg, stored } from './base';
import type { Planner } from '../planner.svelte';

export const savingPart = {
  /** Save the days changed since the last save. False if that failed (they stay waiting). */
  async flush(this: Planner): Promise<boolean> {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    if (!this.pending.size) return true;
    const keys = [...this.pending];
    this.pending.clear();
    const taken = new Map(keys.map((k) => [k, this.unsent.get(k) ?? {}]));
    for (const k of keys) this.unsent.delete(k);
    try {
      // Saved with what was done to them, and (signed in) that queued to go to the account.
      await db.commit(
        keys
          .filter((k) => Object.keys(taken.get(k)!).length)
          .map((k) => ({ kind: 'day', key: k, patch: taken.get(k)! })),
        !!this.session,
      );
    } catch (e) {
      for (const k of keys) {
        this.unsent.set(k, merge(taken.get(k)!, this.unsent.get(k) ?? {}));
        this.pending.add(k);
      }
      this.saveFailed(e);
      return false;
    }
    if (this.session) this.sync.kick();
    this.saveError = null;
    this.saveTries = 0;
    this.post({ t: 'days', keys });
    void db.requestPersistence();
    return true;
  },

  /**
   * A save failed (storage full, or the browser refused): say so until one works, and try
   * again, less often each time, up to once a minute. Nothing reloads meanwhile.
   */
  /** Everything is about to be replaced: a save still waiting would write the old plan back over it. */
  dropPending(this: Planner): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    this.pending.clear();
    this.unsent.clear();
  },

  /**
   * A repeating series, goal, review or the shared settings changed from `prev` to `next` (null:
   * none): saved with what changed, and (signed in) that queued to go to the account.
   */
  async saveRecord(this: Planner, kind: RecordKind, key: string, prev: unknown, next: unknown): Promise<void> {
    const patch = stamp(diff(kind, prev, next), this.hlc.now());
    if (!Object.keys(patch).length) return;
    await db.commit([{ kind, key, patch }], !!this.session);
    if (this.session) this.sync.kick();
  },

  /**
   * Where habits sit was each device's own until 30 Nov 2026. A device that had moved them to
   * their own section sends that once, so the account's other devices follow without picking
   * it again (the default needs no sending).
   */
  async shareHabitsPlace(this: Planner): Promise<void> {
    try {
      if (await db.getMeta('habitsShared')) return;
      if (this.settings.habitsPlace === 'separate')
        await this.saveRecord(
          'settings',
          'main',
          sharedSettings({ ...this.settings, habitsPlace: 'checklist' }),
          sharedSettings(this.settings),
        );
      await db.putMeta('habitsShared', true);
    } catch (e) {
      console.error('Could not share where habits sit', e);
    }
  },

  saveFailed(this: Planner, e: unknown): void {
    console.error('Could not save', e);
    this.saveError = e instanceof DOMException && e.name === 'QuotaExceededError' ? 'full' : 'failed';
    if (!this.saveTimer)
      this.saveTimer = setTimeout(() => void this.flush(), Math.min(60_000, 2000 * 2 ** this.saveTries++));
  },

  post(this: Planner, m: Msg): void {
    try {
      this.bc?.postMessage(m);
    } catch {
      /* ignore */
    }
  },

  /** Another tab wrote something: reload what we have cached. */
  async onMessage(this: Planner, m: Msg): Promise<void> {
    // Its changes are in the outbox: this tab may be the one that sends them.
    this.sync.kick();
    if (m.t === 'account') return this.loadSession();
    if (m.t === 'all') return this.reloadAll();
    if (m.t === 'goals') {
      this.goals = await db.getGoals();
      return;
    }
    if (m.t === 'reviews') {
      this.reviews = await db.getReviews();
      return;
    }
    if (m.t === 'lists') {
      this.lists = await db.getLists();
      return;
    }
    if (m.t === 'settings') {
      const s = await db.getSettings();
      if (!s) return;
      const prev = this.settings;
      this.settings = stored(s);
      if (prev.defStart !== this.settings.defStart || prev.defWrap !== this.settings.defWrap) this.rebuildUnstored();
      return;
    }
    if (m.t === 'series') {
      this.series = await db.getAllSeries();
      this.rebuildUnstored();
      return;
    }
    for (const k of m.keys) {
      if (!(k in this.days)) continue;
      // One key at a time, after the await. What was done here and not saved yet (saves wait a
      // moment) goes on top of what's stored, path by path, the later of each winning: neither
      // is lost (shared/lww.ts).
      if (this.unsent.has(k)) {
        const replica = merge(await db.getReplica('day', k), this.unsent.get(k) ?? {});
        const d = normalizeDay(fromPaths('day', k, replica));
        if (d) this.days = { ...this.days, [k]: d };
        continue;
      }
      const d = await db.getDay(k);
      if (d) {
        this.days = { ...this.days, [k]: d };
        this.stored.add(k);
      } else if (this.stored.has(k)) {
        // Deleted (an import or erase on another device): back to a day built from repeats.
        this.stored.delete(k);
        this.days = { ...this.days, [k]: this.blankDay(k) };
      }
    }
  },

  /**
   * Two devices each started a timer on this day before hearing of the other. normalizeDay() shows
   * one, but only shows it: left unsaved, the other would be running again as soon as that one
   * was done. So it's set aside for good, as a start on one device does it (A.settleTimers),
   * and it says so. Every device that sees it makes the same change.
   */
  async settleTimers(this: Planner, key: string): Promise<void> {
    const replica = merge(await db.getReplica('day', key), this.unsent.get(key) ?? {});
    const raw = fromPaths('day', key, replica) as { items?: unknown[] } | null;
    const active = ((raw?.items ?? []) as Item[]).filter(isActive);
    const shown = this.days[key];
    if (active.length < 2 || !shown) return;
    const going = new Map(active.map((i) => [i.id, i]));
    // As it was before one gave way: what's set aside here is a change from that.
    const was: Day = {
      ...shown,
      items: shown.items.map((i) => {
        const r = going.get(i.id);
        return r && !isActive(i) ? { ...i, status: r.status, endedAt: r.endedAt, pausedAt: r.pausedAt } : i;
      }),
    };
    const next = A.settleTimers(was, shown);
    this.put(next, was);
    const winner = A.activeItem(next);
    const lost = was.items.find((i) => isActive(i) && i.id !== winner?.id);
    if (!winner || !lost || key !== this.today) return;
    const text = `${lost.title} was paused: ${winner.title} was started on another device.`;
    this.nudge = { text, at: Date.now(), quiet: true };
    this.say(text);
  },

  /** Records changed from the account: reload them here and in this device's other tabs. */
  fromAccount(this: Planner, ids: string[]): void {
    const keys = ids.filter((id) => id.startsWith('day:')).map((id) => id.slice(4));
    const msgs: Msg[] = [];
    if (ids.some((id) => id.startsWith('settings:'))) msgs.push({ t: 'settings' });
    if (ids.some((id) => id.startsWith('series:'))) msgs.push({ t: 'series' });
    if (ids.some((id) => id.startsWith('goal:'))) msgs.push({ t: 'goals' });
    if (ids.some((id) => id.startsWith('review:'))) msgs.push({ t: 'reviews' });
    if (ids.some((id) => id.startsWith('list:'))) msgs.push({ t: 'lists' });
    if (keys.length) msgs.push({ t: 'days', keys });
    if (keys.some((k) => !(k in this.days) && k < this.today)) void this.loadPast();
    this.landing = this.landing.then(async () => {
      for (const m of msgs) {
        this.post(m);
        await this.onMessage(m);
      }
      for (const k of keys) if (k in this.days) await this.settleTimers(k);
    });
  },

  setCatchingUp(this: Planner, on: boolean): void {
    if (this.catchUpTimer) clearTimeout(this.catchUpTimer);
    this.catchUpTimer = null;
    if (on) {
      this.catchingUp = true;
      // Not for long: an account slow to answer shouldn't keep the timer from working.
      this.catchUpTimer = setTimeout(() => this.setCatchingUp(false), CATCH_UP_MS);
      return;
    }
    if (!this.catchingUp) return;
    this.catchingUp = false;
    void this.landing.then(() => this.runHeld());
  },

  /**
   * A timer tap while catching up waits until caught up, then goes ahead if what it was tapped
   * on is as it was; otherwise it says so (a timer stopped on another device, say). True: held.
   */
  whenCurrent(this: Planner, title: string, sig: () => string, run: () => void): boolean {
    if (!this.catchingUp) return false;
    this.held = { title, sig, was: sig(), run };
    this.nudge = { text: CATCHING_UP, at: Date.now(), quiet: true };
    this.say(CATCHING_UP);
    return true;
  },

  /** whenCurrent() for a task: it waits on that task's timer. */
  whenTaskCurrent(this: Planner, id: string, run: () => void): boolean {
    const sig = () => {
      const it = this.item(id);
      return it ? timerOf(it) : '';
    };
    return this.whenCurrent(this.item(id)?.title ?? 'That task', sig, run);
  },

  runHeld(this: Planner): void {
    const h = this.held;
    this.held = null;
    if (this.nudge?.text === CATCHING_UP) this.nudge = null;
    if (!h) return;
    if (h.sig() === h.was) return h.run();
    const text = `${h.title} was changed on another device. Have a look, then try again.`;
    this.nudge = { text, at: Date.now(), quiet: true };
    this.say(text);
  },

  /**
   * Repeating tasks saved before they had an order take the order they have on the latest
   * stored day up to today, the plan as the user last arranged it.
   */
  async fillSeriesOrder(this: Planner): Promise<void> {
    const base = Object.keys(this.days)
      .filter((k) => this.stored.has(k) && k <= this.today)
      .sort()
      .pop();
    const next = orderSeries(this.series, base ? this.days[base] : undefined);
    if (next === this.series) return;
    this.series = next;
    for (const s of next) await db.putSeries(s);
    this.rebuildUnstored();
  },

  /** Days that exist only as templates get rebuilt after repeating items or defaults change. */
  rebuildUnstored(this: Planner): void {
    const next = { ...this.days };
    for (const k of Object.keys(next)) if (!this.stored.has(k)) next[k] = this.blankDay(k);
    this.days = next;
  },

  async reloadAll(this: Planner): Promise<void> {
    // Everything is read first and swapped in at once: meanwhile the plan on screen stays as it
    // was, rather than a day rebuilt from repeating tasks that a tap could save over the real one.
    const keys = [...new Set([this.viewKey, this.today, addDays(this.today, 1), SOMEDAY, ...this.weekKeys])];
    const [s, series, goals, reviews, lists, recent, got] = await Promise.all([
      db.getSettings(),
      db.getAllSeries(),
      db.getGoals(),
      db.getReviews(),
      db.getLists(),
      db.getDays(addDays(this.today, -RECENT_DAYS), addDays(this.today, -1)),
      Promise.all(keys.map((k) => db.getDay(k))),
    ]);
    this.dropPending();
    this.goals = goals;
    this.reviews = reviews;
    this.lists = lists;
    this.settings = s ? stored(s) : { ...DEFAULT_SETTINGS };
    this.series = series;
    const days: Record<string, Day> = {};
    this.stored.clear();
    for (const d of [...recent, ...got.filter((d): d is Day => !!d)]) {
      days[d.key] = d;
      this.stored.add(d.key);
    }
    for (const k of keys) days[k] ??= this.blankDay(k);
    this.days = days;
    this.sheet = null;
    this.confirm = null;
    this.resched = null;
    await this.loadPast();
  },
};

export type SavingPart = typeof savingPart;
