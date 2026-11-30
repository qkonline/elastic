// Notifications and reminders still to come: time's up, heads-ups, habits, the review and the wrap-up.
// Part of the store: these are methods of Planner (planner.svelte.ts), kept here by subject.

import { habitMet, isHabit, progressText } from '../habits';
import { weekId } from '../review';
import { type HeadsUp, headsUps, type Note } from '../reminders';
import { worked } from '../schedule';
import { addDays, atMinutes, fT, minutesInto, mondayOf } from '../time';
import type { Day } from '../types';
import type { Planner } from '../planner.svelte';

export const alertsPart = {
  /** Notifications still to come: the running timer's time's up, and heads-ups before fixed times. */
  alerts(this: Planner): { at: number; note: Note }[] {
    const now = Date.now();
    const out: { at: number; note: Note }[] = [];
    for (const d of Object.values(this.days)) {
      const it = d.items.find((i) => i.status === 'running');
      // Work on a Boardo card counts up, with no time's up.
      if (!it || it.card || this.alerted.has(it.id)) continue;
      const left = it.min - worked(it, minutesInto(d.key, now));
      if (left > 0)
        out.push({ at: now + left * 60000, note: { title: "Time's up", body: it.title, tag: 'timer-' + it.id } });
    }
    for (const h of this.headsUps()) out.push({ at: h.at, note: this.headsUpNote(h) });
    for (const r of this.habitReminders()) if (r.at > now) out.push(r);
    const rv = this.reviewReminder();
    if (rv && rv.at > now) out.push(rv);
    const end = this.endReminder();
    if (end && end.at > now) out.push(end);
    return out;
  },

  /** At the wrap-up of a day under way, if asked for: end it. */
  endReminder(this: Planner): { at: number; note: Note } | null {
    const d = this.days[this.today];
    if (!this.settings.endRemind || !d || d.dayStarted == null || d.dayEnded != null) return null;
    return {
      at: atMinutes(d.key, d.wrap),
      note: { title: 'End your day?', body: 'See what got done and choose what moves', tag: 'end-' + d.key },
    };
  },

  /** This week's review, at its day and time, if it hasn't been done. */
  reviewReminder(this: Planner): { at: number; note: Note } | null {
    const { reviewDay, reviewAt } = this.settings;
    const key = addDays(mondayOf(this.today), (reviewDay + 6) % 7);
    const id = weekId(key);
    if (this.reviews.some((r) => r.id === id)) return null;
    return {
      at: atMinutes(key, reviewAt),
      note: { title: 'Your week in review', body: 'A few minutes to look back at your week', tag: 'review-' + id },
    };
  },

  /** Today's habits with a reminder that aren't done yet. */
  habitReminders(this: Planner): { at: number; note: Note }[] {
    // Today's, and tomorrow's for the early morning (pushes are booked a day ahead).
    return [this.today, addDays(this.today, 1)].flatMap((k) => this.habitRemindersOn(this.days[k]));
  },

  habitRemindersOn(this: Planner, d: Day | undefined): { at: number; note: Note }[] {
    if (!d || d.dayEnded != null) return [];
    const n = minutesInto(d.key, this.clock);
    return d.items
      .filter(isHabit)
      .filter(
        (i) => i.habit.remindAt != null && i.status !== 'skipped' && (i.habit.type === 'quit' || !habitMet(d, i, n)),
      )
      .map((i) => {
        const tag = `habit-${d.key}-${i.seriesId ?? i.id}`;
        const so = progressText(d, i, n);
        const body = i.habit.type === 'quit' ? 'A reminder for today' : so ? `${so} so far` : 'Not done yet today';
        return { at: atMinutes(d.key, i.habit.remindAt!), note: { title: i.title, body, tag } };
      });
  },

  /** Fixed-time tasks on Today and the day after (for the small hours), with their heads-up times. */
  headsUps(this: Planner): HeadsUp[] {
    // As planned, not as planOf() shows a flexible day not started yet: that plan runs from now,
    // so a fixed task after others would move later every minute and its heads-up never come.
    const days = [this.today, addDays(this.today, 1)].map((k) => this.days[k]).filter(Boolean);
    return headsUps(days, this.settings.fixedLead, this.clock);
  },

  /** A day as the plan sees it: with a flexible start, today's plan runs from now until it's started. */
  planOf(this: Planner, d: Day): Day {
    if (!this.settings.flexStart || d.key !== this.today || d.dayStarted != null) return d;
    const start = Math.ceil(minutesInto(d.key, this.clock) / 5) * 5;
    return { ...d, dayStart: start, wrap: start + this.settings.dayLength };
  },

  headsUpNote(this: Planner, h: HeadsUp): Note {
    return { title: `Coming up at ${fT(h.start, this.settings.clock24)}`, body: h.it.title, tag: h.tag };
  },

  dismissHeadsUp(this: Planner, h: HeadsUp): void {
    this.dismissedHeadsUps = [...this.dismissedHeadsUps, h.tag + h.startsAt];
  },
};

export type AlertsPart = typeof alertsPart;
