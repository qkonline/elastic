// The person's lists ("Work", "Home"): adding, renaming, recolouring, ordering and deleting them,
// and which list a task is in. My tasks (MY_TASKS) is always there and holds every task without a
// list, so deleting a list puts its tasks back in My tasks.
// Part of the store: these are methods of Planner (planner.svelte.ts), kept here by subject.

import { uid } from '../actions';
import * as db from '../db';
import type { Day, Hue, Item, List, Series } from '../types';
import { MY_TASKS, MY_TASKS_LIST, SOMEDAY } from '../types';
import type { Planner } from '../planner.svelte';

/** Which list a task or series is in. */
const inList = (x: Pick<Item, 'listId'>, id: string) => (x.listId || MY_TASKS) === id;

export const listsPart = {
  /** The list a task is in: My tasks when it has none, or its list was deleted. */
  listOf(this: Planner, it: Pick<Item, 'listId'>): List {
    const id = it.listId || MY_TASKS;
    return this.allLists.find((l) => l.id === id) ?? this.allLists.find((l) => l.id === MY_TASKS) ?? MY_TASKS_LIST;
  },

  /** The list new tasks go in (Settings → Your day), My tasks if that one's gone. */
  defaultList(this: Planner): List {
    return this.listOf({ listId: this.settings.defList });
  },

  async saveList(this: Planner, l: List | null, id: string): Promise<void> {
    // My tasks is stored only once it's been changed; until then it's the built-in one.
    const prev = this.lists.find((x) => x.id === id) ?? null;
    this.lists = l ? [...this.lists.filter((x) => x.id !== id), l] : this.lists.filter((x) => x.id !== id);
    await this.saveRecord('list', id, prev, l);
    this.post({ t: 'lists' });
  },

  addList(this: Planner, o: { name: string; hue: Hue }): List {
    const l: List = {
      id: uid(),
      name: o.name.trim().slice(0, 60) || 'Untitled',
      hue: o.hue,
      order: Math.max(0, ...this.allLists.map((x) => x.order)) + 1,
    };
    void this.saveList(l, l.id);
    this.say(`List added: ${l.name}`);
    return l;
  },

  /** Rename or recolour a list. Its tasks that follow its colour take the new one, from today on. */
  async editList(this: Planner, id: string, patch: { name?: string; hue?: Hue }): Promise<void> {
    const cur = this.listOf({ listId: id });
    if (cur.id !== id) return;
    const next: List = { ...cur, ...patch, name: (patch.name ?? cur.name).trim().slice(0, 60) || cur.name };
    await this.saveList(next, id);
    if (patch.hue && patch.hue !== cur.hue) await this.relist(id, (it) => (it.listHue ? { hue: patch.hue! } : null));
    this.say(`${next.name} saved`);
  },

  /** Up or down the order of lists. */
  async moveList(this: Planner, id: string, dir: -1 | 1): Promise<void> {
    const all = this.allLists;
    const i = all.findIndex((l) => l.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= all.length) return;
    const swapped = [...all];
    [swapped[i], swapped[j]] = [swapped[j], swapped[i]];
    // Every list gets its place again, so ties and gaps from other devices don't matter.
    for (const [n, l] of swapped.entries())
      if (l.order !== n || !this.lists.some((x) => x.id === l.id)) await this.saveList({ ...l, order: n }, l.id);
  },

  /** Delete a list: its tasks go back to My tasks, keeping the colour they have. */
  async removeList(this: Planner, id: string): Promise<void> {
    this.confirm = null;
    if (id === MY_TASKS) return;
    const l = this.lists.find((x) => x.id === id);
    if (!l) return;
    await this.saveList(null, id);
    if (this.settings.defList === id) this.setSettings({ defList: MY_TASKS });
    if (this.listFilter === id) this.setListFilter(null);
    await this.relist(id, () => ({ listId: null, listHue: false }));
    this.say(`List deleted: ${l.name}. Its tasks are in My tasks.`);
  },

  /**
   * Change the tasks in a list from today on: on stored days not ended, on No day yet, and their
   * repeating series. Days gone by keep what they had.
   */
  async relist(this: Planner, id: string, change: (it: Item | Series) => Partial<Item> | null): Promise<void> {
    await this.flush();
    const from = this.today;
    const days = new Map((await db.getDays(from, '9999-12-31')).map((d) => [d.key, d]));
    for (const [k, d] of Object.entries(this.days))
      if (k >= from && (this.stored.has(k) || k === SOMEDAY)) days.set(k, d);
    const someday = this.days[SOMEDAY] ?? (await db.getDay(SOMEDAY));
    if (someday) days.set(SOMEDAY, someday);
    for (const d of days.values()) {
      if (d.dayEnded != null) continue;
      let changed = false;
      const items = d.items.map((it) => {
        if (!inList(it, id) || it.card) return it;
        const p = change(it);
        if (!p) return it;
        changed = true;
        return { ...it, ...p } as Item;
      });
      if (changed) this.put({ ...d, items } as Day);
    }
    for (const s of this.series) {
      if (!inList(s, id) || (s.until && s.until < from)) continue;
      const p = change(s);
      if (!p) continue;
      const next = { ...s, ...p } as Series;
      this.series = this.series.map((x) => (x.id === s.id ? next : x));
      await this.saveRecord('series', s.id, s, next);
    }
    this.post({ t: 'series' });
    this.rebuildUnstored();
  },

  /** Today shows only this list's tasks (null: all of them). Kept on this device. */
  setListFilter(this: Planner, id: string | null): void {
    this.listFilter = id;
    try {
      if (id) localStorage.setItem(LIST_FILTER_KEY, id);
      else localStorage.removeItem(LIST_FILTER_KEY);
    } catch {
      /* storage blocked */
    }
  },

  /** Whether a task shows on Today with the list filter as it is. */
  showsInFilter(this: Planner, it: Item): boolean {
    const f = this.listFilter;
    if (!f || !this.allLists.some((l) => l.id === f)) return true;
    // A running timer always shows, whatever list it's in.
    return inList(it, f) || it.status === 'running' || it.status === 'paused';
  },
};

export const LIST_FILTER_KEY = 'elastic-day:list-filter';

export type ListsPart = typeof listsPart;
