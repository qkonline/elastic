// The link to Boardo: what a card item sends, following Boardo's word on done, and starting or finishing a card.
// Part of the store: these are methods of Planner (planner.svelte.ts), kept here by subject.

import * as A from '../actions';
import { timerOf } from '../../../shared/lww';
import { type BoardoCard } from '../boardo.svelte';
import { isActive } from '../schedule';
import { atMinutes } from '../time';
import type { Hue, Item } from '../types';
import { isHue } from '../types';
import { BOARDO_HEARD_MS } from './base';
import type { Planner } from '../planner.svelte';

export const boardoPart = {
  /** Boardo has this card, and it isn't done: not my part, and not the whole card. */
  openInBoardo(this: Planner, cardId: string): boolean {
    const c = this.boardo.cards.find((x) => x.id === cardId);
    return !!c && c.myDone == null && !c.completed;
  },

  /**
   * Boardo is where a card is done or not. One finished here and reopened there (my part
   * undone, or set back to In progress) goes back to set aside on Today, its time kept, so it
   * doesn't stay done in the timeline while Projects offers it again. Only a finish Boardo has
   * surely heard of by the time these cards were asked for (`askedAt`): a Done tapped meanwhile,
   * or on another device that hasn't sent it yet, stands.
   */
  followBoardo(this: Planner, askedAt: number): void {
    const day = this.days[this.today];
    if (!day || day.dayEnded != null) return;
    let next = day;
    for (const it of day.items) {
      if (!it.card || it.status !== 'done' || !this.openInBoardo(it.card.id) || this.boardo.waiting(it.card.id))
        continue;
      if (it.endedAt == null || atMinutes(day.key, it.endedAt) > askedAt - BOARDO_HEARD_MS) continue;
      next = A.reopen(next, it.id, this.n);
    }
    if (next !== day) this.put(next);
  },

  /**
   * Start work on a Boardo card from Projects: a task with no length (it counts up), at the
   * current point, like any task started. A card already going here is resumed or opened.
   */
  startCard(this: Planner, c: BoardoCard): void {
    if (!this.isToday) return;
    if (this.locked) return this.sayLocked();
    if (this.waiting) return this.askToStartDay('timer');
    const work = () =>
      this.day.items
        .filter((i) => i.card?.id === c.id)
        .map(timerOf)
        .join();
    if (this.whenCurrent(c.title, work, () => this.startCard(c))) return;
    const going = this.day.items.find((i) => i.card?.id === c.id && isActive(i));
    if (going) {
      if (going.status === 'paused') this.resume(going.id);
      else this.openSheet({ type: 'task', id: going.id });
      return;
    }
    const hue: Hue = c.board.hue === 'rose' ? 'orange' : isHue(c.board.hue) ? (c.board.hue as Hue) : 'cyan';
    const it = A.newItem({ title: c.title, min: 0, kind: 'task', hue, card: { id: c.id, board: c.board.id } });
    this.update((d) => A.addItem(d, it, this.n));
    this.startItem(it.id);
  },

  /**
   * My part of a card is done, with no timer. It takes no place in the plan: the mark goes to
   * Boardo, and Projects ticks it. A card going here is finished as usual, and one set aside
   * today is finished so its row in the timeline agrees. Undo takes the mark back.
   */
  markCardDone(this: Planner, c: BoardoCard): void {
    if (!this.isToday) return;
    if (this.locked) return this.sayLocked();
    if (this.waiting) return this.askToStartDay('check');
    const mine = () => this.day.items.filter((i) => i.card?.id === c.id);
    const work = () => mine().map(timerOf).join();
    if (this.whenCurrent(c.title, work, () => this.markCardDone(c))) return;
    const going = mine().find(isActive);
    if (going) return this.done(going.id);
    const setAside = mine()
      .filter((i) => i.status === 'postponed')
      .at(-1);
    const mark = (type: 'done' | 'undone') =>
      void this.boardo.send([{ type, board: c.board.id, cardId: c.id, sessionId: 'done', at: Date.now() }]);
    const status = (id: string, s: Item['status']) => this.update((d) => A.patchItem(d, id, { status: s }));
    if (setAside) status(setAside.id, 'done');
    else mark('done');
    const text = `${c.title} marked done`;
    this.say(text);
    this.nudge = {
      text,
      at: Date.now(),
      quiet: true,
      undo: () => {
        this.nudge = null;
        if (setAside) status(setAside.id, 'postponed');
        else mark('undone');
        this.say(`${c.title}: undone`);
      },
    };
  },

  /** Stop work on a card without finishing it: Postpone, for a card. */
  setAside(this: Planner, id: string): void {
    const it = this.item(id);
    if (!it?.card || this.whenTaskCurrent(id, () => this.setAside(id))) return;
    this.confirm = null;
    this.update((d) => A.patchItem(d, id, A.setAside(it, this.n)), `${it.title} set aside`);
  },
};

export type BoardoPart = typeof boardoPart;
