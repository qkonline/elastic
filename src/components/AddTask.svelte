<script lang="ts">
  import { getContext, untrack } from 'svelte';
  import { cubicOut } from 'svelte/easing';
  import { slide } from 'svelte/transition';
  import { planner as P } from '../lib/planner.svelte';
  import { addDays, clockToDay, dL, fT, hhmm, hm, keyDate, shortDate } from '../lib/time';
  import { habitDefaults } from '../lib/habits';
  import { stripSegs } from '../lib/rows';
  import { isPartial } from '../lib/schedule';
  import { parseQuick } from '../lib/parse';
  import { pastedSteps } from '../lib/steps';
  import type { Ends } from '../lib/repeat';
  import type { Habit, Hue, Kind } from '../lib/types';
  import { hueColor, SOMEDAY, untimed } from '../lib/types';
  import { reducedMotion } from '../lib/ui.svelte';
  import Fields from './Fields.svelte';
  import HabitFields from './HabitFields.svelte';
  import ColourNote from './ColourNote.svelte';
  import KindChips from './KindChips.svelte';
  import ListPick from './ListPick.svelte';
  import RepeatFields, { repeatShort } from './RepeatFields.svelte';
  import SwitchRow from './SwitchRow.svelte';

  // The name, type, length and colour are always shown; repeating is behind a switch that opens
  // its choices in place. A task's length starts as Settings says (No time by default): with no
  // time, it's a check, ticked off on the checklist instead of timed.
  // Added from the week grid at a time: a fixed time at that time.
  // Added from the Habits screen: a habit to start with (`preset`: one of its starter examples,
  // filled in). From Someday: no day yet. A list's + says what to start with: a check (`kind`
  // 'check', a task with No time) or a length (`min`, the Timeline's).
  let {
    at,
    kind: startKind,
    min: startLength,
    someday = false,
    preset,
    listId: startList,
  }: {
    at?: number;
    kind?: Kind;
    min?: number;
    someday?: boolean;
    preset?: { title: string; hue: Hue; habit: Habit };
    listId?: string;
  } = $props();
  let title = $state(untrack(() => preset?.title ?? ''));
  let kind = $state<Kind>(
    untrack(() => (preset ? 'habit' : startKind === 'check' ? 'task' : (startKind ?? (at != null ? 'fixed' : 'task')))),
  );
  let hue = $state<Hue | null>(untrack(() => preset?.hue ?? null));
  // Its list: the one it was added from, else the one Today is showing, else the default.
  let listId = $state(
    untrack(
      () =>
        startList ??
        (P.listFilter && P.allLists.some((l) => l.id === P.listFilter) ? P.listFilter : P.defaultList().id),
    ),
  );
  const list = $derived(P.listOf({ listId }));
  // With lists, a task takes its list's colour until another is picked (not a habit's).
  const follows = $derived(hue == null && kind !== 'habit' && kind !== 'buffer' && P.allLists.length > 1);
  // Buffers and fixed times always take time, so they start at 30 minutes when No time was
  // picked; going back to Task brings No time back, so trying a type costs nothing.
  const startMin = untrack(() => startLength ?? (startKind === 'check' ? 0 : P.settings.defLength));
  const startsTimed = untrack(() => kind === 'buffer' || kind === 'fixed');
  let wasNone = startsTimed && startMin === 0;
  let min = $state(wasNone ? 30 : startMin);
  const timed = $derived(kind === 'buffer' || kind === 'fixed' || (kind === 'task' && min > 0));
  function pickKind(k: Kind) {
    if ((k === 'buffer' || k === 'fixed') && min === 0) ((min = 30), (wasNone = true));
    else if (k === 'task' && wasNone && min === 30) ((min = 0), (wasNone = false));
    kind = k;
  }
  function pickMin(m: number) {
    min = m;
    wasNone = false;
  }
  const lengthNote = $derived(
    kind === 'buffer'
      ? 'How much time it keeps free.'
      : kind === 'fixed'
        ? 'How long it takes, from its time.'
        : min === 0
          ? 'A check: a box to tick, with no timer. Pick a length to plan it on the timeline.'
          : 'On the timeline, with a timer to start, pause and finish.',
  );
  // A habit: what it asks for and on which days (it always repeats).
  let habit = $state<Habit>(untrack(() => (preset ? { ...preset.habit } : habitDefaults('check'))));
  let habitRepeat = $state('Every day');
  let repeats = $state(false);
  let repeat = $state('Every day');
  let ends = $state<Ends>(null);
  // Fixed items default to the next quarter hour, half an hour from now (after midnight on a
  // late day, that's still this day).
  const defaultFixed = Math.ceil((P.nowToday() + 30) / 15) * 15;
  let fixedStr = $state(hhmm(untrack(() => at) ?? defaultFixed));
  const late = $derived(Math.max(P.day.wrap, P.isToday ? P.n : 0));
  // When: the day on screen, another day, or Someday (no day yet, to plan later).
  let when = $state<'here' | 'day' | 'someday'>(untrack(() => (someday ? 'someday' : 'here')));
  let date = $state(untrack(() => addDays(P.viewKey < P.today ? P.today : P.viewKey, 1)));
  const tomorrow = $derived(addDays(P.today, 1));
  const named = (k: string) => (k === P.today ? 'Today' : k === tomorrow ? 'Tomorrow' : shortDate(keyDate(k)));
  const WHEN = $derived([
    ['here', named(P.viewKey)],
    ['day', 'Another day'],
    ['someday', 'No day yet'],
  ] as const);
  const target = $derived(when === 'here' ? P.viewKey : when === 'someday' ? SOMEDAY : date || P.viewKey);
  const elsewhere = $derived(target !== P.viewKey);
  const dayName = $derived(
    target === P.today ? 'today' : target === tomorrow ? 'tomorrow' : shortDate(keyDate(target)),
  );

  let lines = $state<string[]>([]);
  const ok = $derived(!!title.trim() || lines.length > 0);
  // A timed task or buffer goes on the end of the day: show the day's strip with it added, and
  // when the day would then end.
  const preview = $derived.by(() => {
    if (P.locked || elsewhere || !timed || kind === 'fixed' || kind === 'habit') return null;
    const rows = P.sch.rows.filter(
      (r) => !untimed(r.it.kind) && r.it.status !== 'skipped' && !(r.it.status === 'postponed' && !isPartial(r.it)),
    );
    if (!rows.length) return null;
    const segs = stripSegs(P.sch.rows, P.planDay.dayStarted != null);
    return { segs, end: Math.max(P.sch.finish, ...rows.map((r) => r.end)) + min };
  });
  const past = $derived(preview ? Math.round(preview.end - P.planDay.wrap) : 0);
  const sel = $derived(hue ?? (follows ? list.hue : kind === 'fixed' ? 'indigo' : kind === 'habit' ? 'lime' : 'cyan'));
  const placeholder = $derived(
    when === 'someday'
      ? 'What can wait for a day?'
      : P.isToday
        ? 'What else today?'
        : `What else on ${shortDate(keyDate(P.viewKey))}?`,
  );
  // A habit's fields change a lot with its kind and how often, so its sheet keeps one height.
  const sheet = getContext<{ tall: boolean } | undefined>('sheet');
  $effect(() => {
    if (sheet) sheet.tall = kind === 'habit';
  });
  const unfold = () => ({ duration: reducedMotion.current ? 0 : 220, easing: cubicOut });

  // On another day (or Someday) a time is simply that time of day.
  const fixedAtPicked = $derived(fixedStr ? (elsewhere ? hm(fixedStr) : clockToDay(hm(fixedStr), late)) : defaultFixed);

  // Several lines pasted in: one task each, all set as below.
  function paste(e: ClipboardEvent) {
    const got = pastedSteps(e);
    if (!got) return;
    if (got.length > 1 && kind !== 'habit') lines = got;
    title = got.length > 1 && kind !== 'habit' ? '' : (got[0] ?? '');
  }
  let field: HTMLInputElement | null = $state(null);
  let added = $state(0);
  /** Add this one and stay for the next. */
  function another() {
    if (!ok) return;
    const n = lines.length || 1;
    addAll(true);
    added += n;
    title = '';
    lines = [];
    field?.focus();
  }
  function addAll(more: boolean) {
    const names = lines.length ? lines : [title.trim()];
    names.forEach((t, i) => addOne(t, more || i < names.length - 1));
  }
  const add = () => ok && addAll(false);
  // What the name says: "30m at 3pm #Work" sets the length, a fixed time and the list.
  const read = (t: string) => (kind === 'habit' ? null : parseQuick(t, P.allLists, P.settings.clock24));
  const reads = $derived.by(() => {
    const q = !lines.length ? read(title) : null;
    if (!q || q.title === title.trim()) return [];
    return [
      q.min != null ? dL(q.min) : '',
      q.at != null ? `at ${fT(q.at, P.settings.clock24)}` : '',
      q.listId ? P.listOf({ listId: q.listId }).name : '',
    ].filter(Boolean);
  });
  function addOne(name: string, more: boolean) {
    if (kind === 'habit') {
      void P.addTask({ title: name, min: 0, kind, hue: sel, fixedAt: null, repeat: habitRepeat, habit, more, listId });
      return;
    }
    const q = read(name)!;
    let k: Kind = timed ? kind : 'check';
    let m = timed ? Math.max(1, min) : 0;
    if (q.min != null) {
      m = q.min;
      if (k === 'check') k = 'task';
    }
    let fixedAt = k === 'fixed' ? fixedAtPicked : null;
    if (q.at != null) {
      k = 'fixed';
      m = m || 30;
      fixedAt = elsewhere ? q.at : clockToDay(q.at, late);
    }
    const lid = q.listId ?? listId;
    const own = !(follows || (hue == null && q.listId && P.allLists.length > 1));
    void P.addTask({
      title: q.title,
      more,
      min: m,
      kind: k,
      hue: own ? sel : P.listOf({ listId: lid }).hue,
      fixedAt,
      repeat: repeats && when !== 'someday' ? repeat : 'Once',
      ends: repeats && when !== 'someday' ? ends : null,
      on: elsewhere ? target : undefined,
      listId: lid,
      listHue: !own && k !== 'buffer',
    });
  }
  const enter = (e: KeyboardEvent) => e.key === 'Enter' && !e.isComposing && add();
</script>

<div class="head">
  <span class="h">{kind === 'habit' ? 'New habit' : 'New task'}</span>
  <button class="close-x" aria-label="Close" onclick={() => P.closeSheet()}>×</button>
</div>
<div class="body">
  <input
    class="name large-text"
    data-autofocus
    bind:this={field}
    bind:value={title}
    onkeydown={enter}
    onpaste={paste}
    {placeholder}
    aria-label="Task name"
  />

  {#if reads.length}
    <p class="reads" aria-live="polite">
      Reads as <b>{reads.join(' · ')}</b>
    </p>
  {/if}

  {#if lines.length}
    <div class="lines">
      <span class="lnote">{lines.length} tasks, one for each line</span>
      <ul>
        {#each lines as l, i (i)}<li>{l}</li>{/each}
      </ul>
      <button class="btn-plain" onclick={() => (lines = [])}>Clear them</button>
    </div>
  {/if}

  <div class="group">
    <KindChips {kind} {hue} habit onpick={pickKind} />
    {#if kind === 'fixed'}
      <label class="at" transition:slide={unfold()}>
        <span>At</span>
        <input class="time" type="time" aria-label="Time" bind:value={fixedStr} />
      </label>
    {/if}
  </div>

  {#if kind !== 'habit'}
    <div class="group" transition:slide={unfold()}>
      <Fields field="duration" label="Length" none={kind === 'task'} {min} onMin={pickMin} />
      <p class="lnote">{lengthNote}</p>
    </div>
  {/if}

  {#if kind !== 'buffer'}
    <div transition:slide={unfold()}>
      <Fields field="colour" hue={sel} onHue={(h) => (hue = h)} ringBg="var(--bg)" />
      {#if kind !== 'habit' && P.allLists.length > 1}
        <ColourNote follows={hue == null} {list} onfollow={() => (hue = null)} />
      {/if}
    </div>
  {/if}

  {#if kind !== 'habit'}
    <ListPick {listId} onpick={(id) => (listId = id)} />
  {/if}

  {#if kind === 'habit'}
    <div transition:slide={unfold()}>
      <HabitFields
        {habit}
        repeat={habitRepeat}
        onchange={(h, r) => {
          habit = h;
          habitRepeat = r;
        }}
      />
    </div>
  {:else}
    <div class="group">
      <span class="label" id="when-l">When</span>
      <div class="where" role="radiogroup" aria-labelledby="when-l">
        {#each WHEN as [w, label] (w)}
          <button role="radio" aria-checked={when === w} class:on={when === w} onclick={() => (when = w)}
            >{label}</button
          >
        {/each}
      </div>
      {#if when === 'day'}
        <input class="date" type="date" aria-label="Date" min={P.today} bind:value={date} transition:slide={unfold()} />
      {:else if when === 'someday'}
        <p class="lnote" transition:slide={unfold()}>It waits in {list.name} until you give it a day.</p>
      {/if}
    </div>
    {#if when !== 'someday'}
      <div class="props" transition:slide={unfold()}>
        <SwitchRow
          label="Repeats"
          note={repeats ? repeatShort(repeat, ends, P.today) : 'Just this once'}
          on={repeats}
          ontoggle={() => (repeats = !repeats)}
        >
          <RepeatFields
            {repeat}
            {ends}
            day={target}
            from={target}
            today={P.today}
            onchange={(r, e) => {
              repeat = r;
              ends = e;
            }}
          />
        </SwitchRow>
      </div>
    {/if}
    {#if preview}
      <div class="preview" transition:slide={unfold()}>
        <div class="pbar" aria-hidden="true">
          {#each preview.segs as g (g.key)}
            <span class:gap={g.gap} class:faded={g.faded} style:flex-grow={g.min} style:--c={g.c}></span>
          {/each}
          <span class="new" style:flex-grow={min} style:--c={kind === 'buffer' ? 'var(--line)' : hueColor(sel)}></span>
        </div>
        <span
          >Your day would end at <b>{fT(preview.end, P.settings.clock24)}</b>{#if past > 0}<span class="past"
              >, {dL(past)} past your wrap-up</span
            >{/if}.</span
        >
      </div>
    {/if}
  {/if}
</div>
<div class="foot">
  <span class="note" role="status">
    {added && !title && !lines.length
      ? `${added} added.`
      : kind === 'habit'
        ? P.settings.habitsPlace === 'separate'
          ? 'Goes in your Habits, on each day it is due.'
          : 'Goes on your checklist, on each day it is due.'
        : when === 'someday'
          ? `Goes to ${list.name}, with no day yet.`
          : elsewhere
            ? !timed
              ? `Goes on the checklist ${target === tomorrow ? 'tomorrow' : `on ${dayName}`}.`
              : kind === 'fixed'
                ? `Goes in the plan ${target === tomorrow ? 'tomorrow' : `on ${dayName}`} at ${fT(fixedAtPicked, P.settings.clock24)}.`
                : `Goes to the end of ${target === tomorrow ? 'tomorrow' : dayName}.`
            : !timed
              ? 'Goes on your checklist, above the timeline.'
              : kind === 'fixed'
                ? `Goes in the plan at ${fT(fixedAtPicked, P.settings.clock24)}.`
                : 'Goes to the end of the day. Drag it to reorder.'}
  </span>
  <button class="cancel" onclick={() => P.closeSheet()}>{added ? 'Done' : 'Cancel'}</button>
  {#if kind !== 'habit' && !preset}
    <button class="cancel" disabled={!ok} onclick={another}>Add another</button>
  {/if}
  <button class="add" class:ok disabled={!ok} onclick={add}
    >{kind === 'habit' ? 'Add habit' : lines.length ? `Add ${lines.length} tasks` : 'Add task'}</button
  >
</div>

<style>
  .reads {
    margin: -6px 0 0;
    font: 400 13px/1.4 var(--font);
    color: var(--muted);
  }
  .reads b {
    font-weight: 500;
    color: var(--text);
  }
  .past {
    color: var(--redT);
  }
  .lines {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
  }
  .lines ul {
    margin: 0;
    padding-left: 18px;
    max-height: 160px;
    overflow-y: auto;
    font: 400 15px/1.5 var(--font);
  }
  .cancel:disabled {
    opacity: 0.45;
  }
  .head {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 16px 20px 6px;
  }
  .h {
    flex: 1;
    font: 600 20px/1.2 var(--font);
    letter-spacing: -0.01em;
  }
  .body {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 6px 20px 16px;
    display: flex;
    flex-direction: column;
    gap: 18px;
  }
  /* When the keyboard leaves little room, scroll the form rather than squash its fields. */
  .body > :global(*) {
    flex-shrink: 0;
  }
  .name {
    height: 54px;
    border-radius: var(--r-ctl);
    border: 1px solid var(--line);
    background: var(--raised);
    padding: 0 18px;
    font: 400 17px/1 var(--font);
    color: var(--text);
    outline: none;
    box-sizing: border-box;
    width: 100%;
  }
  .name:focus,
  .name:focus-visible {
    border: 1.5px solid var(--text);
  }
  /* Where the new task lands: the day's strip, with it on the end. */
  .preview {
    padding: 12px;
    border-radius: var(--r-ctl);
    background: var(--bg);
    display: flex;
    flex-direction: column;
    gap: 8px;
    font: 400 13px/1.3 var(--font);
    color: var(--muted);
  }
  .pbar {
    display: flex;
    gap: 2px;
    height: 14px;
  }
  .pbar span {
    flex: 1 1 0;
    min-width: 2px;
    border-radius: var(--r-bar);
    background: var(--c);
  }
  .pbar .faded {
    opacity: 0.4;
  }
  .pbar .gap {
    background: var(--border);
  }
  .pbar .new {
    outline: 2px solid var(--text);
    outline-offset: 1px;
  }
  .preview b {
    font-weight: 600;
    color: var(--text);
  }
  .group {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  /* When: three choices side by side, the picked one raised (as in Reschedule). */
  .where {
    display: flex;
    gap: 2px;
    padding: 3px;
    border-radius: var(--r-ctl);
    background: var(--bg);
    border: 1px solid var(--border);
  }
  .where button {
    flex: 1 1 auto;
    min-height: 40px;
    padding: 0 6px;
    white-space: nowrap;
    border: none;
    border-radius: var(--r-sm);
    background: transparent;
    color: var(--muted);
    font: 400 14px/1.2 var(--font);
    cursor: pointer;
  }
  .where button.on {
    background: var(--raised);
    color: var(--text);
    font-weight: 500;
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.12);
  }
  .date {
    width: 100%;
    min-width: 0;
    height: 44px;
    padding: 0 10px;
    border-radius: var(--r-ctl);
    border: 1px solid var(--border);
    background: var(--raised);
    color: var(--text);
    font: 400 15px/1 var(--font);
    box-sizing: border-box;
  }
  .lnote {
    margin: 0;
    font: 400 13px/1.4 var(--font);
    color: var(--muted);
    text-wrap: pretty;
  }
  .at {
    display: flex;
    align-items: center;
    gap: 10px;
    font: 400 14px/1 var(--font);
    color: var(--muted);
  }
  /* Optional properties: one card, a row per switch (SwitchRow). */
  .props {
    border: 1px solid var(--border);
    border-radius: var(--r-card);
    background: var(--raised);
    overflow: hidden;
  }
  .time {
    height: 40px;
    padding: 0 8px;
    border-radius: var(--r-ctl);
    border: none;
    background: var(--sunk);
    color: var(--text);
    font: 400 14px/1 var(--font);
  }
  .foot {
    flex: none;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 12px 20px calc(26px + env(safe-area-inset-bottom));
    border-top: 1px solid var(--border);
  }
  /* Keyboard up: every pixel counts, and the home indicator is hidden behind it anyway. */
  :global(.keyboard-open) .foot {
    padding-bottom: 12px;
    justify-content: flex-end;
  }
  :global(.keyboard-open) .note {
    display: none;
  }
  .note {
    flex: 1;
    min-width: 0;
    font: 400 12px/1.4 var(--font);
    color: var(--muted);
    text-wrap: pretty;
  }
  .cancel {
    height: 48px;
    padding: 0 14px;
    border-radius: var(--r-ctl);
    border: none;
    background: transparent;
    color: var(--muted);
    font: 400 15px/1 var(--font);
    cursor: pointer;
  }
  .add {
    height: 48px;
    padding: 0 22px;
    border-radius: var(--r-ctl);
    border: none;
    background: var(--sunk);
    color: var(--faint);
    font: 400 15px/1 var(--font);
    cursor: default;
    white-space: nowrap;
    transition:
      background 240ms,
      color 240ms;
  }
  .add.ok {
    background: var(--text);
    color: var(--bg);
    cursor: pointer;
  }
</style>
