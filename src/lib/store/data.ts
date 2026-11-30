// Settings, export and import, snapshots kept by the account, erasing everything.
// Part of the store: these are methods of Planner (planner.svelte.ts), kept here by subject.

import * as api from '../account';
import { complete } from '../account';
import {
  download,
  normalizeDay,
  normalizeGoal,
  normalizeList,
  normalizeReview,
  normalizeSeries,
  parseBackup,
} from '../backup';
import * as db from '../db';
import type { Day, Goal, List, Review, Series, Settings } from '../types';
import { sharedSettings } from '../types';
import { THEME_KEY } from './base';
import type { Planner } from '../planner.svelte';

export const dataPart = {
  setSettings(this: Planner, patch: Partial<Settings>): void {
    const prev = this.settings;
    this.settings = { ...this.settings, ...patch };
    if ('defStart' in patch || 'defWrap' in patch) this.rebuildUnstored();
    if ('themePref' in patch) {
      try {
        localStorage.setItem(THEME_KEY, this.settings.themePref);
      } catch {
        /* storage blocked */
      }
    }
    // This device's own settings stored as they are; the shared ones also as a change to send.
    void db
      .putSettings(this.settings)
      .then(() => this.saveRecord('settings', 'main', sharedSettings(prev), sharedSettings(this.settings)))
      .then(() => this.post({ t: 'settings' }))
      .catch((e) => this.saveFailed(e));
  },

  async exportData(this: Planner): Promise<void> {
    await this.flush();
    const [stored, series, goals, reviews, lists] = await Promise.all([
      db.getAllDays().catch(() => [] as Day[]),
      db.getAllSeries().catch(() => this.series),
      db.getGoals().catch(() => this.goals),
      db.getReviews().catch(() => this.reviews),
      db.getLists().catch(() => this.lists),
    ]);
    // Days that couldn't be saved yet come from memory, so a backup keeps them.
    const unsaved = [...this.pending].map((k) => this.days[k]).filter(Boolean);
    const days = [...stored.filter((d) => !this.pending.has(d.key)), ...unsaved];
    download({
      app: 'elastic-day',
      version: 3,
      exportedAt: new Date().toISOString(),
      settings: this.settings,
      series,
      days,
      goals,
      reviews,
      lists,
    });
  },

  async importFile(this: Planner, file: File): Promise<void> {
    const res = parseBackup(await file.text());
    if ('error' in res) {
      this.importMsg = { err: true, t: res.error };
      return;
    }
    if (res.kind === 'day') {
      this.put({ ...this.day, items: res.items, dayStart: res.dayStart, wrap: res.wrap });
      this.importMsg = { err: false, t: 'Imported. Your plan has been replaced with the backup.' };
      return;
    }
    this.dropPending();
    await db.replaceAll(
      {
        days: res.days,
        series: res.series,
        settings: res.settings,
        goals: res.goals,
        reviews: res.reviews,
        lists: res.lists,
      },
      // Signed in, the account follows: deliberately, as of now.
      this.session ? this.hlc.now() : undefined,
    );
    this.sync.kick();
    try {
      localStorage.setItem(THEME_KEY, res.settings.themePref);
    } catch {
      /* storage blocked */
    }
    await this.reloadAll();
    this.post({ t: 'all' });
    this.importMsg = { err: false, t: 'Imported. Everything has been replaced with the backup.' };
  },

  /** The plans the account kept from before they were replaced. */
  async snapshots(this: Planner): Promise<{ id: number; at: number; records: number }[]> {
    const s = this.session;
    if (!s || !complete(s.user)) return [];
    return api.snapshots(s.token).catch(() => []);
  },

  /** Bring one back: like an import, so it's the plan on every device (and what's here now is kept in turn). */
  async bringBack(this: Planner, id: number): Promise<void> {
    const s = this.session;
    this.confirm = null;
    if (!s) return;
    let recs;
    try {
      recs = await api.snapshot(s.token, id);
    } catch (e) {
      this.importMsg = { err: true, t: e instanceof Error ? e.message : String(e) };
      return;
    }
    const of = (kind: string) => recs.filter((r) => r.kind === kind).map((r) => r.data);
    const shared = of('settings')[0] as Partial<Settings> | undefined;
    this.dropPending();
    await db.replaceAll(
      {
        days: of('day')
          .map(normalizeDay)
          .filter((x): x is Day => !!x),
        series: of('series')
          .map(normalizeSeries)
          .filter((x): x is Series => !!x),
        goals: of('goal')
          .map(normalizeGoal)
          .filter((x): x is Goal => !!x),
        reviews: of('review')
          .map(normalizeReview)
          .filter((x): x is Review => !!x),
        lists: of('list')
          .map(normalizeList)
          .filter((x): x is List => !!x),
        settings: { ...this.settings, ...(shared ? sharedSettings(shared) : {}), onboarded: true },
      },
      this.hlc.now(),
    );
    this.sync.kick();
    await this.reloadAll();
    this.post({ t: 'all' });
    this.importMsg = { err: false, t: 'Your plan is back as it was.' };
  },

  /** The account wouldn't take some changes made here: use its copy of those instead. */
  async takeAccounts(this: Planner): Promise<void> {
    await this.flush();
    const ids = await this.sync.takeAccounts();
    for (const id of ids) if (id.startsWith('day:')) this.stored.add(id.slice(4));
    this.fromAccount(ids);
  },

  async eraseAll(this: Planner): Promise<void> {
    this.confirm = null;
    this.dropPending();
    // Signed in, the account's copy goes too: deliberately, as of now.
    await db.replaceAll({ days: [], series: [], settings: null }, this.session ? this.hlc.now() : undefined);
    this.sync.kick();
    try {
      localStorage.removeItem(THEME_KEY);
    } catch {
      /* storage blocked */
    }
    this.alerted.clear();
    this.viewKey = this.today;
    this.weekOff = 0;
    await this.reloadAll();
    this.post({ t: 'all' });
    this.importMsg = {
      err: false,
      t: this.session ? 'Everything erased. You can bring it back below for 30 days.' : 'Everything erased.',
    };
    this.say('Everything erased');
  },
};

export type DataPart = typeof dataPart;
