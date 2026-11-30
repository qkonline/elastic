// Pure transformations of a Day. Each returns a new Day and never mutates its input.
// `n` is "now" in minutes since the day's local midnight.

import { anchored, follows, isActive, isMissed, isPartial, schedule, worked } from './schedule';
import type { Day, Item, Kind } from './types';
import { untimed } from './types';

export function uid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID().slice(0, 12);
  return Math.random().toString(36).slice(2, 14);
}

export function newItem(o: Partial<Item> & { title: string }): Item {
  return {
    id: uid(),
    min: 30,
    kind: 'task',
    fixedAt: null,
    hue: 'cyan',
    status: 'todo',
    startedAt: null,
    endedAt: null,
    pausedAt: null,
    pausedFor: 0,
    repeat: 'Once',
    seriesId: null,
    subtasks: [],
    note: '',
    ...o,
  };
}

/** A fresh, unstarted copy for another day. Drops the repeat and history; unticks steps. */
export function freshCopy(it: Item, extra: Partial<Item> = {}): Item {
  return newItem({
    title: it.title,
    min: it.min,
    kind: it.kind,
    fixedAt: it.fixedAt,
    hue: it.hue,
    note: it.note,
    subtasks: it.subtasks.map((x) => ({ ...x, id: uid(), d: false })),
    ...(it.habit ? { habit: it.habit } : {}),
    ...(it.habitId ? { habitId: it.habitId } : {}),
    ...(it.goalId ? { goalId: it.goalId } : {}),
    ...(it.listId ? { listId: it.listId } : {}),
    ...(it.listHue ? { listHue: true } : {}),
    ...(it.icon ? { icon: it.icon } : {}),
    ...(it.moves ? { moves: it.moves } : {}),
    ...extra,
  });
}

const mapItem = (day: Day, id: string, fn: (it: Item) => Partial<Item>): Day => ({
  ...day,
  items: day.items.map((i) => (i.id === id ? { ...i, ...fn(i) } : i)),
});

export const find = (day: Day, id: string) => day.items.find((i) => i.id === id);
export const activeItem = (day: Day) => day.items.find(isActive);

export function patchItem(day: Day, id: string, patch: Partial<Item>): Day {
  return mapItem(day, id, () => patch);
}

/**
 * Put the started item at the current point in the plan: in front of the first task still to
 * come, so that everything upcoming is planned after it instead of overlapping it. Tasks already
 * missed stay where they are, still missed: only the task being started moves.
 */
function toCurrentPoint(items: Item[], id: string, missed: Set<string>): Item[] {
  const self = items.find((x) => x.id === id);
  if (!self) return items;
  const rest = items.filter((x) => x.id !== id);
  // Checks live in the checklist, so they don't count.
  const at = rest.findIndex((x) => !untimed(x.kind) && x.status === 'todo' && !missed.has(x.id));
  // And after everything already on the record (a task restored or reopened above them can be
  // still to do), so the list stays in the order things happened.
  let lastDone = -1;
  rest.forEach((x, i) => !untimed(x.kind) && x.startedAt != null && (lastDone = i));
  rest.splice(Math.max(at < 0 ? rest.length : at, lastDone + 1), 0, self);
  return rest;
}

/**
 * Starting an item pauses whatever else is running or paused, never marking it done: the time
 * put in stays logged and the rest of it comes straight after the item started, badged
 * "continued", to pick up again later. The item moves to the current point in the plan (see
 * toCurrentPoint). Buffers never start.
 */
export function startItem(day: Day, id: string, n: number): Day {
  const target = find(day, id);
  if (!target || target.kind === 'buffer' || untimed(target.kind)) return day;
  // Starting it again would wipe its time.
  if (isActive(target) || target.status === 'done') return day;
  // Missed as the day will be once this starts it: tasks still to do follow the now line then.
  const missed = new Set(
    schedule({ ...day, dayStarted: day.dayStarted ?? n }, n)
      .rows.filter((r) => r.it.id !== id && isMissed(r, n))
      .map((r) => r.it.id),
  );
  let rest: Item | null = null;
  let back: Item | null = null;
  const items = day.items.map((i): Item => {
    if (i.id === id)
      return { ...i, status: 'running', startedAt: n, endedAt: null, pausedAt: null, pausedFor: 0, marked: false };
    // Work on a Boardo card is never finished by starting something else: it's set aside.
    if (i.card && isActive(i)) return setAside(i, n);
    if (isActive(i)) {
      // Not finished, only paused for the other one: the time put in stays logged (up to now, or
      // to the pause) and the rest comes straight after the task being started. One that had used
      // up its time gets as long as a reopened task.
      const end = i.status === 'paused' ? i.pausedAt! : n;
      const w = end - i.startedAt! - i.pausedFor;
      // Under a minute isn't work to keep a record of: it goes back to do, after the one started.
      if (w < 1) {
        back = { ...i, status: 'todo', startedAt: null, endedAt: null, pausedAt: null, pausedFor: 0 };
        return i;
      }
      rest = restOf(i, w, w >= i.min ? REOPEN_MIN : remainder(i, w));
      return { ...i, status: 'postponed', endedAt: end, pausedAt: null, laterCopy: true };
    }
    return i;
  });
  const ordered = toCurrentPoint(back ? items.filter((x) => x.id !== back!.id) : items, id, missed);
  const after = back ?? rest;
  if (after) ordered.splice(ordered.findIndex((x) => x.id === id) + 1, 0, after);
  // Starting something on a day already ended reopens it.
  return { ...day, dayStarted: day.dayStarted ?? n, dayEnded: null, items: ordered };
}

/**
 * Set aside when another task was started, but it was done: done as of then, and the rest of it
 * (the copy right after the one started) goes.
 */
export function doneInstead(day: Day, id: string, restId: string): Day {
  const it = find(day, id);
  if (!it || it.status !== 'postponed' || !it.laterCopy) return day;
  const rest = find(day, restId);
  const d = rest?.status === 'todo' ? remove(day, restId) : day;
  return mapItem(d, id, () => ({ status: 'done', laterCopy: false }));
}

/**
 * Two devices started different timers: `was` has both going, `shown` the one that stays. The
 * others are set aside as startItem() would have, when that one started: the time put in stays,
 * and what's left comes straight after it. The copy's id comes from the task's, so every device
 * makes the same one.
 */
export function settleTimers(was: Day, shown: Day): Day {
  const winner = activeItem(shown);
  let next = shown;
  for (const i of was.items) {
    if (!winner || !isActive(i) || i.id === winner.id || i.card) continue;
    const end = i.status === 'paused' ? i.pausedAt! : Math.max(i.startedAt! + i.pausedFor, winner.startedAt!);
    const w = end - i.startedAt! - i.pausedFor;
    if (w < 1) {
      next = patchItem(next, i.id, { status: 'todo', startedAt: null, endedAt: null, pausedAt: null, pausedFor: 0 });
      continue;
    }
    next = patchItem(next, i.id, { status: 'postponed', endedAt: end, pausedAt: null, laterCopy: true });
    const id = `${i.id}~rest`;
    if (find(next, id)) continue;
    const items = [...next.items];
    items.splice(items.findIndex((x) => x.id === winner.id) + 1, 0, {
      ...restOf(i, w, w >= i.min ? REOPEN_MIN : remainder(i, w)),
      id,
    });
    next = { ...next, items };
  }
  return next;
}

/**
 * "Start my day": stamp the day and start the first pending task (or fixed item). The plan now
 * runs from this moment, so nothing still to do counts as missed.
 */
export function startDay(day: Day, n: number): Day {
  const timed = (i: Item) => i.status === 'todo' && i.kind !== 'buffer' && !untimed(i.kind);
  const first = day.items.find((i) => timed(i) && i.kind === 'task') ?? day.items.find(timed);
  const d = { ...day, dayStarted: n, dayEnded: null };
  return first ? startItem(d, first.id, n) : d;
}

/** Tick or untick a check (a task with no duration). */
export function toggleCheck(day: Day, id: string, n: number): Day {
  return mapItem(day, id, (i) =>
    i.kind !== 'check' ? {} : i.status === 'done' ? { status: 'todo', endedAt: null } : { status: 'done', endedAt: n },
  );
}

/**
 * Tap a habit: tick or untick a yes/no habit, mark or unmark a slip on a habit to break, or add
 * one to an amount (`by` minutes for a time habit).
 */
export function tapHabit(day: Day, id: string, n: number, by = 1): Day {
  const it = find(day, id);
  if (!it || it.kind !== 'habit' || !it.habit) return day;
  const t = it.habit.type;
  if (t === 'check')
    return mapItem(day, id, (i) =>
      i.status === 'done' ? { status: 'todo', endedAt: null } : { status: 'done', endedAt: n },
    );
  if (t === 'quit') return mapItem(day, id, (i) => ({ progress: i.progress ? 0 : 1 }));
  // An amount stops at its target: taps past it would count things not done. (Typing a number
  // in can still go over.)
  const now = it.progress ?? 0;
  if (t === 'amount') {
    const target = Math.max(1, it.habit.target);
    return now >= target ? day : setProgress(day, id, Math.min(target, now + by), n);
  }
  return setProgress(day, id, now + by, n);
}

/** Put a habit back as it was before a tap (the Undo after one). */
export function restoreHabit(day: Day, id: string, was: Pick<Item, 'progress' | 'status' | 'endedAt'>): Day {
  return mapItem(day, id, () => ({ ...was }));
}

/** Set an amount or time habit's progress (minutes added by hand, for a time habit). */
export function setProgress(day: Day, id: string, value: number, n: number): Day {
  return mapItem(day, id, (i) => {
    const v = Math.max(0, Math.round(value));
    const met = !!i.habit && v >= Math.max(1, i.habit.target);
    return { progress: v, status: met ? 'done' : 'todo', endedAt: met ? (i.endedAt ?? n) : null };
  });
}

/** "End my day": finish whatever is running or paused, and mark the day as ended. */
export function endDay(day: Day, n: number): Day {
  const act = activeItem(day);
  const d = act ? (act.card ? mapItem(day, act.id, (i) => setAside(i, n)) : finish(day, act.id, n)) : day;
  return { ...d, dayEnded: n };
}

/**
 * Work stopped without finishing it, as partly done with the time worked kept: a Boardo card's
 * (another task started, the day ended; the card stays in Projects), or a timer left running on
 * another day when one starts here.
 */
export function setAside(i: Item, n: number): Item {
  const paused = i.status === 'paused';
  return {
    ...i,
    status: 'postponed',
    endedAt: paused ? i.pausedAt : n,
    pausedAt: null,
  };
}

export function reopenDay(day: Day): Day {
  return { ...day, dayEnded: null };
}

export function pause(day: Day, id: string, n: number): Day {
  return mapItem(day, id, (i) => (i.status === 'running' ? { status: 'paused', pausedAt: n } : {}));
}

/** Time paused so far, banked when a paused item resumes or ends (never negative). */
const pausedSoFar = (i: Item, n: number) => i.pausedFor + Math.max(0, n - i.pausedAt!);

export function resume(day: Day, id: string, n: number): Day {
  return mapItem(day, id, (i) =>
    i.status === 'paused' ? { status: 'running', pausedFor: pausedSoFar(i, n), pausedAt: null } : {},
  );
}

export function finish(day: Day, id: string, n: number): Day {
  return mapItem(day, id, (i) => ({
    status: 'done',
    endedAt: n,
    pausedFor: i.status === 'paused' ? pausedSoFar(i, n) : i.pausedFor,
    pausedAt: null,
  }));
}

// ---------- correcting recorded times ----------

/** A range of minutes into the day, inclusive. */
export type Range = [number, number];
const clamp = (v: number, [lo, hi]: Range) => Math.min(hi, Math.max(lo, v));

/** Items whose time is on the record: running, paused, done, or set aside part-way. */
const onRecord = (i: Item) => i.startedAt != null && (isActive(i) || i.status === 'done' || isPartial(i));

/**
 * How far an item's recorded start (and finish, once it has one) can be moved: not before the
 * item before it in time had finished, not past the start of the next one or `limit` (now, on
 * Today), with at least a minute worked. Each range always contains the value it has now.
 */
export function timeBounds(day: Day, id: string, n: number, limit: number): { start: Range; end: Range | null } | null {
  const it = find(day, id);
  if (!it || !onRecord(it)) return null;
  const s0 = it.startedAt!;
  const others = day.items.filter((i) => i.id !== id && onRecord(i));
  const endOf = (i: Item) => (isActive(i) ? n : (i.endedAt ?? i.startedAt!));
  const prevEnd = Math.max(0, ...others.filter((i) => i.startedAt! < s0).map(endOf));
  const nextStart = Math.min(limit, ...others.filter((i) => i.startedAt! > s0).map((i) => i.startedAt!));
  if (isActive(it)) {
    // Running or paused: it can't have started later than the time worked allows.
    const latest = (it.status === 'paused' ? it.pausedAt! : n) - it.pausedFor;
    return { start: [Math.min(prevEnd, s0), Math.max(s0, Math.min(latest, nextStart))], end: null };
  }
  const e0 = it.endedAt ?? s0;
  return {
    start: [Math.min(prevEnd, s0), Math.max(s0, e0 - 1)],
    end: [Math.min(s0 + 1, e0), Math.max(e0, nextStart)],
  };
}

/**
 * Correct when an item started or finished ("I actually started at 9:10"), within timeBounds.
 * A pause longer than the time left in between shrinks to fit, and a day can't have started
 * after its tasks did.
 */
export function retime(day: Day, id: string, t: { start?: number; end?: number }, n: number, limit: number): Day {
  const b = timeBounds(day, id, n, limit);
  const it = find(day, id);
  if (!b || !it) return day;
  const start = t.start != null ? clamp(Math.round(t.start), b.start) : it.startedAt!;
  const patch: Partial<Item> = { startedAt: start };
  if (b.end) {
    const end = t.end != null ? clamp(Math.round(t.end), b.end) : it.endedAt!;
    patch.endedAt = Math.max(end, start + 1);
    patch.pausedFor = Math.min(it.pausedFor, Math.max(0, patch.endedAt - start - 1));
  }
  const next = mapItem(day, id, () => patch);
  return day.dayStarted != null && start < day.dayStarted ? { ...next, dayStarted: start } : next;
}

/** When the day can be said to have started: not after its first task started, or `limit`. */
export function dayStartBounds(day: Day, limit: number): Range | null {
  if (day.dayStarted == null) return null;
  const first = Math.min(limit, ...day.items.filter(onRecord).map((i) => i.startedAt!));
  return [0, Math.max(day.dayStarted, first)];
}

/** Correct when the day started. */
export function retimeDay(day: Day, t: number, limit: number): Day {
  const b = dayStartBounds(day, limit);
  return b ? { ...day, dayStarted: clamp(Math.round(t), b) } : day;
}

/** "Mark done" on a missed item: logged at its planned slot, flagged as never timed. */
export function markDone(day: Day, id: string, start: number, end: number): Day {
  return mapItem(day, id, () => ({
    status: 'done',
    startedAt: start,
    endedAt: end,
    pausedFor: 0,
    pausedAt: null,
    marked: true,
  }));
}

/**
 * "Mark done" on a task still to come, done without its timer: logged as just finished, its
 * planned length back from now (but not before the day started or the last task on the record
 * finished), and moved to the current point so the list stays in the order things happened.
 */
export function markDoneNow(day: Day, id: string, n: number): Day {
  const it = find(day, id);
  if (!it || it.status !== 'todo' || it.kind === 'buffer' || untimed(it.kind) || it.card) return day;
  const missed = new Set(
    schedule({ ...day, dayStarted: day.dayStarted ?? n }, n)
      .rows.filter((r) => r.it.id !== id && isMissed(r, n))
      .map((r) => r.it.id),
  );
  const after = Math.max(
    day.dayStarted ?? n,
    ...day.items.filter((i) => i.id !== id && onRecord(i) && i.endedAt != null).map((i) => i.endedAt!),
  );
  const start = Math.min(n, Math.max(n - it.min, after));
  const done = markDone({ ...day, items: toCurrentPoint(day.items, id, missed) }, id, start, n);
  return { ...done, dayStarted: day.dayStarted ?? n };
}

/**
 * Reopen a done item. Time actually worked stays on the record: the task becomes partly done (like
 * Postpone part-way, "worked 1h · rest later today") and a "continued" copy goes at the current
 * point, planned from now. A task only marked done, or a check, simply goes back to the plan.
 */
export function reopen(day: Day, id: string, n: number): Day {
  const it = find(day, id);
  // A Boardo card: back to set aside, its time kept, to be started again from Projects (a plain
  // copy would lose the card).
  if (it?.card && it.status === 'done') return mapItem(day, id, () => ({ status: 'postponed' }));
  if (it && it.status === 'done' && it.startedAt != null && !it.marked && !untimed(it.kind)) {
    const missed = new Set(
      schedule(day, n)
        .rows.filter((r) => isMissed(r, n))
        .map((r) => r.it.id),
    );
    const w = worked(it, n);
    const copy = { ...restOf(it, w), min: Math.max(REOPEN_MIN, Math.round(it.min - w)), planFrom: n };
    const items = day.items.map((i): Item => (i.id === id ? { ...i, status: 'postponed', laterCopy: true } : i));
    items.push(copy);
    return { ...day, items: toCurrentPoint(items, copy.id, missed) };
  }
  return mapItem(day, id, () => ({
    status: 'todo',
    startedAt: null,
    endedAt: null,
    pausedAt: null,
    pausedFor: 0,
    marked: false,
  }));
}

export const skip = (day: Day, id: string) => patchItem(day, id, { status: 'skipped' });

export function remove(day: Day, id: string): Day {
  return { ...day, items: day.items.filter((i) => i.id !== id) };
}

/** An entry as a person sees it: not what syncing keeps about its timer. */
const seen = ({ run: _r, fix: _f, card, ...it }: Item) => JSON.stringify([it, card?.id]);

/**
 * Take one change back: what it did to a day (`before` to `after`), undone in the day as it is
 * now, entry by entry. What has been changed again since, here or on another device, stays.
 */
export function takeBack(before: Day, after: Day, now: Day): Day {
  const was = new Map(before.items.map((i) => [i.id, i]));
  const did = new Map(after.items.map((i) => [i.id, i]));
  // As the change left it, entry by entry (what's added to the plan elsewhere doesn't matter).
  const asLeft = (i: Item) => did.has(i.id) && seen(did.get(i.id)!) === seen(i);
  let items = now.items
    .filter((i) => was.has(i.id) || !asLeft(i))
    .map((i) => (was.has(i.id) && asLeft(i) ? { ...was.get(i.id)! } : i));
  const here = new Set(now.items.map((i) => i.id));
  before.items.forEach((i, k) => {
    if (!did.has(i.id) && !here.has(i.id)) items.splice(Math.min(k, items.length), 0, i);
  });
  // The order too, unless it has changed again.
  const common = (list: Item[]) => list.filter((i) => did.has(i.id)).map((i) => i.id);
  if (common(now.items).join() === common(after.items.filter((i) => here.has(i.id))).join()) {
    const order = new Map(before.items.map((i, k) => [i.id, k]));
    const mine = items.filter((i) => order.has(i.id)).sort((a, b) => order.get(a.id)! - order.get(b.id)!);
    items = items.map((i) => (order.has(i.id) ? mine.shift()! : i));
  }
  // Another timer has been started meanwhile: one goes at a time.
  if (items.filter(isActive).length > 1) return now;
  const back = <K extends 'dayStarted' | 'dayStart' | 'wrap'>(k: K) => (now[k] === after[k] ? before[k] : now[k]);
  return { ...now, items, dayStarted: back('dayStarted'), dayStart: back('dayStart'), wrap: back('wrap') };
}

/** A buffer moved by hand takes the time of its new place (letThrough() gives it one). */
const unheld = (it: Item): Item => (it.kind === 'buffer' && it.heldAt != null ? { ...it, heldAt: null } : it);

/** Whether two entries are in the same list: the timeline's, or the checklist's checks and habits. */
export const listedWith = (a: Item, b: Item): boolean =>
  untimed(a.kind) === untimed(b.kind) && (a.id === b.id || !untimed(a.kind) || a.status !== 'skipped');

/**
 * Swap with the neighbour in its list: the task sheet's ↑ Earlier / ↓ Later. A check isn't in the
 * timeline, so a task never trades places with one.
 */
export function move(day: Day, id: string, d: -1 | 1): Day {
  const a = [...day.items];
  const i = a.findIndex((x) => x.id === id);
  if (i < 0) return day;
  let j = i + d;
  while (a[j] && !listedWith(a[j], a[i])) j += d;
  if (j < 0 || j >= a.length) return day;
  [a[i], a[j]] = [unheld(a[j]), unheld(a[i])];
  return { ...day, items: a };
}

/** Drop the dragged item before index `over` (items.length = the end). */
export function reorder(day: Day, id: string, over: number): Day {
  const a = [...day.items];
  const from = a.findIndex((i) => i.id === id);
  if (from < 0) return day;
  const [x] = a.splice(from, 1);
  let to = over;
  if (to > from) to--;
  a.splice(to, 0, unheld(x));
  return { ...day, items: a };
}

/**
 * Once the day has started (until it's ended), tasks still to do follow the now line
 * (schedule()), while fixed items and buffers keep their times. Here:
 * - a buffer without a time yet takes the one the plan gives it now (when the day starts, or
 *   once it's added or moved by hand);
 * - a fixed item or buffer that a task still to do in front of it no longer fits before moves
 *   up in front of that task, so the task and the ones after it go after it, in their order
 *   (none overtakes another to fill the time before it).
 * The day as it was when nothing needs to change.
 */
export function letThrough(day: Day, n: number): Day {
  if (day.dayStarted == null || day.dayEnded != null) return day;
  let d = day;
  if (d.items.some((i) => i.kind === 'buffer' && i.status === 'todo' && i.heldAt == null)) {
    const at = new Map(schedule(d, n).rows.map((r) => [r.it.id, r.start]));
    d = {
      ...d,
      items: d.items.map((i) =>
        // Where the plan has it, but not in the past (one added or moved there mid-day).
        i.kind === 'buffer' && i.status === 'todo' && i.heldAt == null
          ? { ...i, heldAt: Math.max(at.get(i.id) ?? n, n) }
          : i,
      ),
    };
  }
  for (let guard = 0; guard < d.items.length; guard++) {
    const { rows, stacked } = schedule(d, n);
    // A full day squeezes tasks to fit before the wrap-up, never before a buffer: whether a task
    // still fits before one is judged from the now line, as on a day with time to spare.
    const plain = stacked ? schedule(d, n, false).rows : rows;
    let move: [string, number] | null = null;
    for (const a of rows) {
      if (!anchored(a.it) || untimed(a.it.kind)) continue;
      const by = a.it.kind === 'buffer' ? plain : rows;
      const late = by.find((r) => r.idx < a.idx && follows(r.it) && r.end > a.start + 0.5);
      if (late) {
        move = [a.it.id, late.idx];
        break;
      }
    }
    if (!move) break;
    // reorder() lets a buffer go of its time, for a move by hand; this one keeps it.
    const held = find(d, move[0])?.heldAt;
    d = reorder(d, move[0], move[1]);
    if (held != null) d = patchItem(d, move[0], { heldAt: held });
  }
  return d;
}

export function setKind(day: Day, id: string, k: Kind): Day {
  return mapItem(day, id, (i) => ({
    kind: k,
    fixedAt: k === 'fixed' && i.fixedAt == null ? day.dayStart : i.fixedAt,
    hue: k === 'fixed' && i.hue === 'cyan' ? 'indigo' : i.hue,
  }));
}

/** Add an item at the end of the day, or a fixed one where its time falls (see placeFixed). */
export function addItem(day: Day, it: Item, n = 0): Day {
  const next = { ...day, items: [...day.items, it] };
  return it.kind === 'fixed' ? placeFixed(next, it.id, n) : next;
}

/**
 * Put a fixed item still to do where its time falls in the plan: in front of the first task
 * still to do that would end after that time (or fixed item that starts after it), so the
 * tasks before it fit and it keeps its time. Used when one is added, moved to another day, or
 * its time or type changes; dragging it, or others around it, is left alone.
 */
export function placeFixed(day: Day, id: string, n: number): Day {
  const it = find(day, id);
  if (!it || it.kind !== 'fixed' || it.fixedAt == null || it.status !== 'todo') return day;
  const t = it.fixedAt;
  const rest = day.items.filter((i) => i.id !== id);
  const after = schedule({ ...day, items: rest }, n).rows.find(
    (r) => r.it.status === 'todo' && !untimed(r.it.kind) && (r.it.kind === 'fixed' ? r.start > t : r.end > t + 0.5),
  );
  const at = after ? after.idx : rest.length;
  rest.splice(at, 0, it);
  return rest.every((x, k) => x === day.items[k]) ? day : { ...day, items: rest };
}

/** A reopened task that had used up its time gets this long to finish. */
export const REOPEN_MIN = 15;

/** Remaining minutes for a remainder copy (never less than 5). */
const remainder = (it: Item, w: number) => Math.max(5, Math.round(it.min - w));

/** The rest of a task set aside part-way through, as a new task badged "continued". */
function restOf(it: Item, w: number, min = remainder(it, w)): Item {
  return newItem({
    title: it.title,
    min,
    hue: it.hue,
    kind: it.kind === 'fixed' ? 'task' : it.kind,
    note: it.note,
    subtasks: it.subtasks,
    goalId: it.goalId ?? null,
    habitId: it.habitId ?? null,
    ...(it.listId ? { listId: it.listId } : {}),
    ...(it.listHue ? { listHue: true } : {}),
    icon: it.icon ?? null,
    continued: true,
  });
}

/**
 * Postpone → Later today.
 * Not started: move to the end of the list.
 * Mid-task: the original becomes `postponed` (keeping its logged time) and a new item with
 * the remaining minutes is appended, badged "continued".
 */
export function postponeLater(day: Day, id: string, n: number): Day {
  const items = [...day.items];
  const i = items.findIndex((x) => x.id === id);
  if (i < 0) return day;
  const it = items[i];
  if (!isActive(it)) {
    items.splice(i, 1);
    items.push({ ...it, status: 'todo' });
    return { ...day, items };
  }
  const pf = it.status === 'paused' ? pausedSoFar(it, n) : it.pausedFor;
  const w = n - it.startedAt! - pf;
  items[i] = { ...it, status: 'postponed', endedAt: n, pausedFor: pf, pausedAt: null, laterCopy: true };
  items.push(restOf(it, w));
  return { ...day, items };
}

/**
 * Move an item to another day (Postpone → Tomorrow, Reschedule → Another day).
 * Returns the updated source day and the copy to append to the target day.
 * Mid-task, the source keeps its logged time and only the remaining minutes move.
 */
export function moveOut(day: Day, id: string, toKey: string, n: number): { day: Day; copy: Item } | null {
  const it = find(day, id);
  if (!it) return null;
  if (isActive(it)) {
    const pf = it.status === 'paused' ? pausedSoFar(it, n) : it.pausedFor;
    const w = n - it.startedAt! - pf;
    const copy = freshCopy(it, {
      min: remainder(it, w),
      kind: it.kind === 'fixed' ? 'task' : it.kind,
      continued: true,
      moves: (it.moves ?? 0) + 1,
    });
    copy.subtasks = it.subtasks.map((x) => ({ ...x }));
    return {
      day: mapItem(day, id, () => ({
        status: 'postponed',
        endedAt: n,
        pausedFor: pf,
        pausedAt: null,
        movedKey: toKey,
        movedId: copy.id,
      })),
      copy,
    };
  }
  const copy = freshCopy(it, { moves: (it.moves ?? 0) + 1 });
  return {
    day: mapItem(day, id, () => ({
      status: 'postponed',
      startedAt: null,
      endedAt: null,
      pausedAt: null,
      pausedFor: 0,
      movedKey: toKey,
      movedId: copy.id,
    })),
    copy,
  };
}

/** Undo a skip or a move. The caller removes the moved copy from its day. */
export function restore(day: Day, id: string): Day {
  // Worked on before it was moved: putting it back as to do would wipe that time.
  if (find(day, id)?.startedAt != null) return day;
  return mapItem(day, id, () => ({ status: 'todo', movedKey: null, movedId: null }));
}

/**
 * Reschedule → Start now / Do it next.
 * With something running or paused, the item goes right after it ("do it next"). Otherwise the
 * caller starts it, and starting moves it to the current point in the plan.
 */
export function reschedNow(day: Day, id: string): { day: Day; start: boolean } {
  if (!find(day, id)) return { day, start: false };
  const act = activeItem(day);
  if (!act) return { day, start: true };
  const items = day.items.filter((i) => i.id !== id);
  items.splice(items.findIndex((i) => i.id === act.id) + 1, 0, find(day, id)!);
  return { day: { ...day, items }, start: false };
}

/** Reschedule → Later today: before the first pending, non-fixed item that starts at or after `tm`. */
export function reschedLater(day: Day, id: string, tm: number, n: number): Day {
  const it = find(day, id);
  if (!it) return day;
  if (tm < n) tm = n;
  const rows = schedule(day, n).rows;
  const items = day.items.filter((i) => i.id !== id);
  const tg = rows.find(
    (r) => r.it.id !== id && r.it.status === 'todo' && r.it.kind !== 'fixed' && r.end > n && r.start >= tm - 1,
  );
  const at = tg ? items.findIndex((i) => i.id === tg.it.id) : items.length;
  items.splice(at, 0, it);
  return { ...day, items };
}

export function clearDay(day: Day): Day {
  return { ...day, items: [], dayStarted: null };
}
