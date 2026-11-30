<script lang="ts">
  import { cubicOut } from 'svelte/easing';
  import { slide } from 'svelte/transition';
  import { isOpen, setOpen } from '../lib/folds.svelte';
  import { planner as P } from '../lib/planner.svelte';
  import { addDays, dL, fT, keyDate, shortDate } from '../lib/time';
  import { hueColor, type Item, type List, MY_TASKS } from '../lib/types';
  import { reducedMotion } from '../lib/ui.svelte';
  import AddRow from './AddRow.svelte';
  import KindMark from './KindMark.svelte';
  import ListForm from './ListForm.svelte';
  import SomedayList from './SomedayList.svelte';

  // Every list with what's in it: tasks still to do this week, by day, then those with no day yet
  // (which `drag`, in the column beside the plan, can be dragged onto a day). Each list folds, and
  // its pencil opens its name, colour and place. New list at the end.
  let { drag = false }: { drag?: boolean } = $props();

  const DAYS = 7;
  const keys = $derived(Array.from({ length: DAYS }, (_, i) => addDays(P.today, i)));
  $effect(() => {
    for (const k of keys) void P.ensureDay(k);
  });
  const unfold = () => ({ duration: reducedMotion.current ? 0 : 220, easing: cubicOut });
  const inList = (it: Item, l: List) =>
    (it.listId || MY_TASKS) === l.id || (l.id === MY_TASKS && !P.allLists.some((x) => x.id === it.listId));
  const still = (it: Item) =>
    (it.status === 'todo' || it.status === 'running' || it.status === 'paused') && it.kind !== 'habit' && !it.card;

  function dayName(k: string): string {
    if (k === P.today) return 'Today';
    if (k === addDays(P.today, 1)) return 'Tomorrow';
    return shortDate(keyDate(k));
  }
  function sub(it: Item): string {
    if (it.kind === 'check') return 'Check';
    if (it.kind === 'fixed' && it.fixedAt != null) return `${dL(it.min)} at ${fT(it.fixedAt, P.settings.clock24)}`;
    return it.kind === 'buffer' ? `${dL(it.min)} kept free` : dL(it.min);
  }
  const lists = $derived(
    P.allLists.map((l) => {
      const days = keys
        .map((k) => ({
          k,
          items: (P.days[k]?.dayEnded == null ? (P.days[k]?.items ?? []) : []).filter(
            (it) => still(it) && inList(it, l),
          ),
        }))
        .filter((d) => d.items.length);
      const loose = P.someday.filter((it) => inList(it, l));
      return { l, days, loose, count: days.reduce((n, d) => n + d.items.length, 0) + loose.length };
    }),
  );
  let editing = $state<string | null>(null);
  let adding = $state(false);

  async function open(k: string, id: string) {
    if (P.screen.type !== 'today') P.openScreen({ type: 'today' });
    if (P.view !== 'day') P.setView('day');
    await P.openTaskOn(k, id);
  }
</script>

<div class="lists">
  {#each lists as { l, days, loose, count } (l.id)}
    {@const shut = !isOpen(`list:${l.id}`, true)}
    <section class="card" aria-label={l.name}>
      {#if editing === l.id}
        <ListForm list={l} onclose={() => (editing = null)} />
      {:else}
        <div class="head" class:shut>
          <button
            class="fold"
            aria-expanded={!shut}
            aria-controls="list-{l.id}"
            onclick={() => setOpen(`list:${l.id}`, shut)}
          >
            <span class="dot" style:background={hueColor(l.hue)}></span>
            <span class="t">{l.name}</span>
            {#if P.defaultList().id === l.id && P.allLists.length > 1}<span class="def">New tasks</span>{/if}
            <span class="n">{count || ''}</span>
            <svg class="chev" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"
              ><path d="M3 4.5l3 3 3-3" /></svg
            >
          </button>
          <button class="edit hit" aria-label="Edit {l.name}" title="Edit {l.name}" onclick={() => (editing = l.id)}>
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"
              ><path d="M10.5 3l2.5 2.5L6 12.5H3.5V10z" /></svg
            >
          </button>
        </div>
        {#if !shut}
          <div class="body" id="list-{l.id}" transition:slide={unfold()}>
            {#each days as d (d.k)}
              <h3 class="when">{dayName(d.k)}</h3>
              <ul class="rows">
                {#each d.items as it (it.id)}
                  <li>
                    <button
                      class="drow"
                      onclick={() => open(d.k, it.id)}
                      aria-label="{it.title}, {dayName(d.k)}, {sub(it)}"
                    >
                      {#if it.kind === 'check'}
                        <span class="box" aria-hidden="true"></span>
                      {:else}
                        <KindMark kind={it.kind} hue={it.hue} size={12} />
                      {/if}
                      <span class="txt">
                        <span class="tt">{it.title}</span>
                        <span class="s">{it.status === 'todo' ? sub(it) : 'Running'}</span>
                      </span>
                    </button>
                  </li>
                {/each}
              </ul>
            {/each}
            {#if loose.length}
              <h3 class="when">No day yet</h3>
              <SomedayList items={loose} {drag} />
            {/if}
            {#if !count}
              <p class="empty">Nothing to do in {l.name} this week.</p>
            {/if}
            <AddRow label="Add to {l.name}" onclick={() => P.openSheet({ type: 'add', someday: true, listId: l.id })} />
          </div>
        {/if}
      {/if}
    </section>
  {/each}
  <section class="card">
    {#if adding}
      <ListForm list={null} onclose={() => (adding = false)} />
    {:else}
      <AddRow label="New list" onclick={() => (adding = true)} />
    {/if}
  </section>
</div>

<style>
  .lists {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .card {
    border-radius: var(--r-card);
    background: var(--raised);
  }
  .head {
    display: flex;
    align-items: center;
    border-radius: var(--r-card) var(--r-card) 0 0;
    background: color-mix(in oklab, var(--accent) 10%, var(--raised));
    border-bottom: 1px solid color-mix(in oklab, var(--accent) 16%, var(--border));
  }
  .head.shut {
    border-radius: var(--r-card);
    border-bottom: none;
  }
  .fold {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 44px;
    padding: 0 8px 0 14px;
    border: none;
    border-radius: inherit;
    background: transparent;
    color: var(--text);
    text-align: left;
    cursor: pointer;
  }
  .dot {
    width: 12px;
    height: 12px;
    border-radius: 50%;
    flex: none;
  }
  .t {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font: 600 15px/1.2 var(--font);
    letter-spacing: -0.01em;
  }
  .def {
    flex: none;
    padding: 3px 6px;
    border-radius: var(--r-sm);
    background: var(--sunk);
    color: var(--muted);
    font: 500 12px/1 var(--font);
  }
  .n {
    margin-left: auto;
    font: 500 13px/1 var(--font);
    font-variant-numeric: tabular-nums;
    color: var(--muted);
  }
  .chev {
    flex: none;
    fill: none;
    stroke: var(--muted);
    stroke-width: 1.6;
    stroke-linecap: round;
    stroke-linejoin: round;
    transform: rotate(180deg);
    transition: transform 200ms ease;
  }
  .shut .chev {
    transform: none;
  }
  .edit {
    --hit-x: 4px;
    --hit-y: 6px;
    flex: none;
    display: grid;
    place-items: center;
    width: 36px;
    height: 36px;
    margin-right: 6px;
    border: none;
    border-radius: var(--r-ctl);
    background: transparent;
    color: var(--muted);
    cursor: pointer;
  }
  .edit svg {
    fill: none;
    stroke: currentColor;
    stroke-width: 1.6;
    stroke-linejoin: round;
  }
  @media (hover: hover) {
    .edit:hover {
      color: var(--text);
    }
  }
  .body {
    padding: 4px 0 2px;
  }
  .when {
    margin: 10px 16px 2px;
    font: 500 13px/1.2 var(--font);
    color: var(--muted);
  }
  .rows {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .drow {
    width: 100%;
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 48px;
    padding: 6px 16px;
    border: none;
    background: transparent;
    color: var(--text);
    text-align: left;
    cursor: pointer;
  }
  .box {
    width: 12px;
    height: 12px;
    flex: none;
    box-sizing: border-box;
    border: 1.5px solid var(--muted);
    border-radius: 3px;
  }
  .txt {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .tt {
    font: 400 15px/1.25 var(--font);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .s {
    font: 400 13px/1.2 var(--font);
    color: var(--muted);
  }
  .empty {
    margin: 10px 16px 4px;
    font: 400 14px/1.4 var(--font);
    color: var(--muted);
  }
  @media (hover: hover) {
    .drow:hover {
      background: var(--sunk);
    }
  }
</style>
