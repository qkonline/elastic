<script lang="ts">
  import { planner as P } from '../lib/planner.svelte';
  import { hueColor } from '../lib/types';

  // Above Today's lists once there's more than My tasks: show every task, or one list's. The
  // times still come from the whole plan. Kept on this device.
  const f = $derived(P.listFilter && P.allLists.some((l) => l.id === P.listFilter) ? P.listFilter : null);
</script>

{#if P.allLists.length > 1}
  <div class="filter" role="group" aria-label="Show tasks from" data-no-swipe>
    <button class="chip" aria-pressed={!f} onclick={() => P.setListFilter(null)}>All</button>
    {#each P.allLists as l (l.id)}
      <button class="chip" aria-pressed={f === l.id} onclick={() => P.setListFilter(f === l.id ? null : l.id)}>
        <span class="dot" style:background={hueColor(l.hue)}></span>{l.name}
      </button>
    {/each}
  </div>
{/if}

<style>
  .filter {
    display: flex;
    gap: 6px;
    margin: 12px 0 0;
    padding: 0 var(--px);
    overflow-x: auto;
    scrollbar-width: none;
  }
  .filter::-webkit-scrollbar {
    display: none;
  }
  .chip {
    flex: none;
    gap: 8px;
    height: 36px;
    padding: 0 12px;
  }
  .dot {
    width: 10px;
    height: 10px;
    border-radius: 50%;
  }
  .chip[aria-pressed='true'] .dot {
    box-shadow: 0 0 0 2px var(--bg);
  }
</style>
