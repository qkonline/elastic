<script lang="ts">
  import { planner as P } from '../lib/planner.svelte';
  import { dragShifts, timelineRows } from '../lib/rows';
  import { dayStats } from '../lib/schedule';
  import ItemRow from './ItemRow.svelte';
  import NowLine from './NowLine.svelte';
  import { cubicOut } from 'svelte/easing';
  import { slide } from 'svelte/transition';
  import { isOpen, setOpen } from '../lib/folds.svelte';
  import { reducedMotion } from '../lib/ui.svelte';
  import AddRow from './AddRow.svelte';
  import SectionHead from './SectionHead.svelte';

  let listEl: HTMLOListElement | null = $state(null);

  const showTimes = $derived(
    !P.isToday || P.settings.showTimes === 'always' || (P.settings.showTimes === 'started' && P.day.dayStarted != null),
  );
  // A list picked above Today leaves out the other lists' tasks (and the pauses drawn under them);
  // the times stay those of the whole plan.
  const all = $derived(
    timelineRows({
      day: P.day,
      rows: P.sch.rows,
      n: P.n,
      isToday: P.isToday,
      showTimes,
      clock24: P.settings.clock24,
      count: (it) => P.repeatCount(it),
    }),
  );
  const rows = $derived.by(() => {
    if (!P.listFilter) return all;
    let hid = false;
    return all.filter((r) => {
      if (r.type === 'item') return !(hid = !P.showsInFilter(r.it));
      return !(r.type === 'pause' && hid);
    });
  });
  // While a task is dragged, the rows between its old and new place slide to open a gap.
  const shifts = $derived(dragShifts(rows, P.drag, P.day.items.length));
  // The title bar's count, as everywhere else: a task counts once, and is done once all of it is.
  const st = $derived(dayStats(P.day, P.n));
  const moved = (key: string) => (shifts[key] ? `translateY(${shifts[key]}px)` : undefined);
  // Its title bar folds it like the other lists; the row at its foot adds a timed task.
  const opened = $derived(isOpen('timeline'));
  const length = $derived(P.settings.defLength || 30);
  const unfold = () => ({ duration: reducedMotion.current ? 0 : 220, easing: cubicOut });
</script>

<div class="thead">
  <SectionHead
    icon="timed"
    title="Timeline"
    tally={st.tasks ? `${st.tasksDone}/${st.tasks}` : ''}
    open={opened}
    ontoggle={() => setOpen('timeline', !opened)}
    controls="timeline-rows"
  />
</div>
{#if opened}
  <div id="timeline-rows" transition:slide={unfold()}>
    {#if rows.length}
      <ol
        class="timeline"
        class:no-times={!showTimes}
        class:sorting={!!P.drag}
        bind:this={listEl}
        aria-label="Plan for the day"
      >
        {#each rows as r (r.key)}
          {#if r.type === 'item'}
            <ItemRow v={r} list={() => listEl} shift={shifts[r.key] ?? 0} />
          {:else if r.type === 'gap'}
            <li class="gap" style:transform={moved(r.key)}>
              <span></span>
              <span class="gline"><span></span></span>
              <span class="gtext"><span>{r.gap}</span> unaccounted for</span>
            </li>
          {:else if r.type === 'pause'}
            <!-- The task above, paused part-way: its bar goes on through the pause (drawn like idle
           time) to a short piece of its own colour where it finished. -->
            <li class="gap pause" style:transform={moved(r.key)}>
              <span></span>
              <span class="gline"><span></span></span>
              <span class="gtext"><span>{r.pause}</span> paused</span>
              <span></span>
              <span class="pbar" style:--bar={r.bar} style:opacity={r.faded ? 0.45 : 1}><span></span></span>
              <span class="ptext">{r.then}</span>
            </li>
          {:else if r.type === 'wrap'}
            <li class="wrap" style:transform={moved(r.key)}>
              <span></span>
              <span class="wline"></span>
              <span class="wtext">Wrap-up at {r.at}</span>
            </li>
          {:else}
            <li class="now" aria-label="Now" style:transform={moved(r.key)}><NowLine /></li>
          {/if}
        {/each}
      </ol>
    {/if}
    {#if !P.locked}
      <div class="qa"><AddRow label="Add a task" onclick={() => P.openSheet({ type: 'add', min: length })} /></div>
    {/if}
  </div>
{/if}

<style>
  .thead {
    margin: 14px var(--px) 0;
  }
  .qa {
    margin: 4px var(--px) 0;
    border-radius: var(--r-card);
    background: var(--raised);
  }
  .timeline {
    position: relative;
    list-style: none;
    margin: 0;
    padding: 10px var(--px) 12px;
    display: flex;
    flex-direction: column;
  }
  /* The day as one line: down the middle of the colour bars, joining them (and idle stretches)
     from the first task to the last. Above the rows' backgrounds, under the bars. */
  .timeline::before {
    content: '';
    position: absolute;
    z-index: 1;
    top: 10px;
    bottom: 12px;
    left: calc(var(--px) + var(--tc) + var(--sc) / 2 - 1px);
    width: 2px;
    border-radius: 1px;
    background: var(--line);
    pointer-events: none;
  }
  /* Times hidden (setting, or the day hasn't started): drop their column, and the spine and
     tasks move over into the space. Every row sizes that column from --tc. */
  .timeline.no-times {
    --tc: 0px;
  }
  .timeline.no-times :global(.times) {
    padding: 0;
  }
  .gap {
    display: grid;
    grid-template-columns: var(--tc) var(--sc) minmax(0, 1fr);
    min-height: 30px;
    align-items: center;
  }
  /* Idle time: a hatched stretch of the colour bar. */
  .gline {
    align-self: stretch;
    display: flex;
    justify-content: center;
    padding: 2px 0;
  }
  .gline span {
    width: 8px;
    border-radius: var(--r-bar);
    background: repeating-linear-gradient(135deg, var(--line) 0 3px, transparent 3px 6px);
  }
  .gtext {
    font: 400 13px/1 var(--font);
    color: var(--muted);
    padding-left: 10px;
  }
  .gtext span {
    color: var(--orT);
  }
  /* A pause inside a finished task: the hatched stretch, then the task's bar again where it
     finished. */
  .pause {
    grid-template-rows: 30px auto;
  }
  .pbar {
    position: relative;
    z-index: 2;
    align-self: stretch;
    display: flex;
    justify-content: center;
    min-height: 26px;
  }
  .pbar span {
    width: 8px;
    border-radius: var(--r-bar);
    background: var(--bar);
  }
  .ptext {
    align-self: start;
    padding: 2px 0 0 10px;
    font: 400 13px/1.2 var(--font);
    color: var(--muted);
  }
  /* Rows glide out of the way while a task is dragged (the lifted row follows the finger). */
  .sorting > :global(li:not(.lifted)) {
    transition: transform 180ms ease;
  }
  /* Where the wrap-up falls on a day running late: a dashed red rule across the plan. */
  .wrap {
    position: relative;
    display: grid;
    grid-template-columns: var(--tc) var(--sc) minmax(0, 1fr);
    align-items: center;
    min-height: 30px;
  }
  .wrap::before {
    content: '';
    position: absolute;
    left: var(--tc);
    right: 0;
    top: 50%;
    border-top: 1.5px dashed #f87171;
  }
  .wline {
    position: relative;
    z-index: 2;
    justify-self: center;
    width: 8px;
    height: 8px;
    border-radius: var(--r-bar);
    background: #f87171;
  }
  .wtext {
    position: relative;
    justify-self: start;
    margin-left: 10px;
    padding: 0 8px 0 0;
    background: var(--bg);
    font: 500 13px/1.2 var(--font);
    color: var(--redT);
  }
  .now {
    display: grid;
    grid-template-columns: var(--tc) minmax(0, 1fr);
    align-items: center;
    height: 22px;
    position: relative;
    z-index: 2;
  }
</style>
