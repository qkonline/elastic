// Goals and reviews.
// Part of the store: these are methods of Planner (planner.svelte.ts), kept here by subject.

import * as A from '../actions';
import { addQuarters, goalProgress, quarterOf, snapshot, suggestStatus } from '../goals';
import { type DueReview, reviewNumbers, weekRange } from '../review';
import type { Goal, Review } from '../types';
import type { Planner } from '../planner.svelte';

export const goalsPart = {
  async saveGoal(this: Planner, g: Goal): Promise<void> {
    const prev = this.goals.find((x) => x.id === g.id) ?? null;
    this.goals = [...this.goals.filter((x) => x.id !== g.id), g];
    await this.saveRecord('goal', g.id, prev, g);
    this.post({ t: 'goals' });
  },

  addGoal(this: Planner, o: Pick<Goal, 'title' | 'why' | 'target' | 'milestones'> & { quarter: string }): Goal {
    const order = Math.max(-1, ...this.goals.filter((g) => g.quarter === o.quarter).map((g) => g.order)) + 1;
    const g: Goal = { id: A.uid(), status: 'open', order, ...o };
    void this.saveGoal(g);
    this.say(`Goal added: ${g.title}`);
    return g;
  },

  editGoal(this: Planner, id: string, patch: Partial<Omit<Goal, 'id'>>): void {
    const g = this.goals.find((x) => x.id === id);
    if (g) void this.saveGoal({ ...g, ...patch });
  },

  toggleMilestone(this: Planner, id: string, mid: string): void {
    const g = this.goals.find((x) => x.id === id);
    if (g) this.editGoal(id, { milestones: g.milestones.map((m) => (m.id === mid ? { ...m, done: !m.done } : m)) });
  },

  async removeGoal(this: Planner, id: string): Promise<void> {
    this.confirm = null;
    const g = this.goals.find((x) => x.id === id);
    this.goals = this.goals.filter((x) => x.id !== id);
    await this.saveRecord('goal', id, g ?? null, null);
    this.post({ t: 'goals' });
    if (g) this.say(`Goal deleted: ${g.title}`);
  },

  /** An unfinished goal carried into the next quarter: the same goal, starting again as open. */
  carryGoal(this: Planner, id: string): void {
    const g = this.goals.find((x) => x.id === id);
    if (!g) return;
    const next = addQuarters(g.quarter, 1);
    if (this.goals.some((x) => x.quarter === next && x.title === g.title)) return;
    this.addGoal({ quarter: next, title: g.title, why: g.why, target: g.target, milestones: g.milestones });
  },

  progressOf(this: Planner, g: Goal) {
    return goalProgress(g, this.dayAt, this.today, this.nowToday());
  },

  /** The numbers for this week so far, or any stretch of days. */
  numbersFor(this: Planner, from: string, to: string) {
    return reviewNumbers(this.dayAt, from, to, this.today, this.nowToday(), this.lists);
  },

  thisWeek(this: Planner): [string, string] {
    return weekRange(this.today);
  },

  /** The goals a review looks at: the quarter's (for a week, the quarter it ends in). */
  goalsFor(this: Planner, due: { kind: 'week' | 'quarter'; id: string; to: string }): Goal[] {
    const q = due.kind === 'quarter' ? due.id : quarterOf(due.to);
    return this.goals.filter((g) => g.quarter === q).sort((a, b) => a.order - b.order);
  },

  /** Finish a review: keep its numbers and where each goal stood, to read back later. */
  async finishReview(this: Planner, due: DueReview): Promise<void> {
    // A quarter's goals not marked take the result the review suggested.
    if (due.kind === 'quarter')
      for (const g of this.goalsFor(due))
        if (g.status === 'open') this.editGoal(g.id, { status: suggestStatus(this.progressOf(g)) });
    const goals = this.goalsFor(due).map((g) => snapshot(g, this.progressOf(g)));
    const r: Review = {
      id: due.id,
      kind: due.kind,
      from: due.from,
      to: due.to,
      done: Date.now(),
      numbers: this.numbersFor(due.from, due.to),
      goals,
    };
    await this.saveReview(r);
    this.say(due.kind === 'week' ? 'Weekly review done' : 'Quarterly review done');
  },

  /** Not this time: the review goes away until the next one. */
  async skipReview(this: Planner, due: DueReview): Promise<void> {
    await this.saveReview({
      id: due.id,
      kind: due.kind,
      from: due.from,
      to: due.to,
      done: null,
      numbers: null,
      goals: [],
    });
  },

  async saveReview(this: Planner, r: Review): Promise<void> {
    const prev = this.reviews.find((x) => x.id === r.id) ?? null;
    this.reviews = [...this.reviews.filter((x) => x.id !== r.id), r];
    await this.saveRecord('review', r.id, prev, r);
    this.post({ t: 'reviews' });
  },
};

export type GoalsPart = typeof goalsPart;
