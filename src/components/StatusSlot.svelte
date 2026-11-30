<script lang="ts">
  import { planner as P } from '../lib/planner.svelte';
  import BoardoOffer from './BoardoOffer.svelte';
  import ComingUp from './ComingUp.svelte';
  import NotifyPrompt from './NotifyPrompt.svelte';
  import RefusedNote from './RefusedNote.svelte';
  import ReviewDue from './ReviewDue.svelte';
  import RunningElsewhere from './RunningElsewhere.svelte';
  import SaveError from './SaveError.svelte';
  import UnfinishedDay from './UnfinishedDay.svelte';

  // One place at the top of Today for what the app has to say (the user's plan, Phase 4). What
  // can't wait always shows in full: a save failing, changes the account wouldn't take, a timer
  // running on another day, a day nobody ended. Of the rest (a fixed time coming up, the weekly
  // review, Boardo's offer, notifications), the first shows and the others wait behind "N more".
  // `all` false (the other screens): only what can't wait, and what's coming up.
  let { all = true }: { all?: boolean } = $props();

  const today = $derived(P.view === 'day' && P.isToday);
  const B = P.boardo;
  const rest = $derived(
    (
      [
        ['coming', 'Coming up', !!P.comingUp],
        ['review', 'Weekly review', all && today && !!P.dueReview],
        ['boardo', 'Boardo cards', all && !!B.match && !B.connected && !B.declined],
        ['notify', 'Notifications', all && today && !!P.notifyPrompt],
      ] as const
    )
      .filter(([, , on]) => on)
      .map(([id, name]) => ({ id, name })),
  );
  let more = $state(false);
  const shown = $derived(more ? rest : rest.slice(0, 1));
  const hidden = $derived(more ? [] : rest.slice(1));
</script>

<SaveError />
<RefusedNote />
<RunningElsewhere />
{#if all}<UnfinishedDay />{/if}
{#each shown as s (s.id)}
  {#if s.id === 'coming'}<ComingUp />
  {:else if s.id === 'review'}<ReviewDue />
  {:else if s.id === 'boardo'}<BoardoOffer />
  {:else}<NotifyPrompt />{/if}
{/each}
{#if hidden.length}
  <button
    class="more"
    onclick={() => (more = true)}
    aria-label="Show {hidden.length} more: {hidden.map((h) => h.name).join(', ')}"
  >
    <span class="n">{hidden.length} more</span>
    <span class="w">{hidden.map((h) => h.name).join(', ')}</span>
    <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M3 4.5l3 3 3-3" /></svg>
  </button>
{:else if more && rest.length > 1}
  <button class="more" onclick={() => (more = false)}>
    <span class="n">Show fewer</span>
    <svg class="up" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M3 4.5l3 3 3-3" /></svg>
  </button>
{/if}

<style>
  .more {
    display: flex;
    align-items: center;
    gap: 8px;
    width: calc(100% - 2 * var(--px));
    min-height: 44px;
    margin: 6px var(--px) 0;
    padding: 0 14px;
    box-sizing: border-box;
    border: 1px dashed var(--border);
    border-radius: var(--r-card);
    background: transparent;
    color: var(--muted);
    text-align: left;
    cursor: pointer;
  }
  .n {
    flex: none;
    font: 500 14px/1.2 var(--font);
    color: var(--text);
  }
  .w {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font: 400 13px/1.2 var(--font);
  }
  svg {
    flex: none;
    margin-left: auto;
    fill: none;
    stroke: var(--muted);
    stroke-width: 1.6;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .up {
    transform: rotate(180deg);
  }
</style>
