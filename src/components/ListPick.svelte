<script lang="ts">
  import { planner as P } from '../lib/planner.svelte';
  import { hueColor } from '../lib/types';

  // Which list a task is in, in New task and Edit task: a chip per list, each with its colour.
  // Shown once there's more than My tasks. Under the colour swatches, `ColourNote` says whether
  // the task takes its list's colour.
  let { listId, onpick }: { listId: string; onpick: (id: string) => void } = $props();
</script>

{#if P.allLists.length > 1}
  <div class="group">
    <span class="label" id="list-l">List</span>
    <div class="lists" role="radiogroup" aria-labelledby="list-l">
      {#each P.allLists as l (l.id)}
        <button
          class="chip"
          role="radio"
          aria-checked={listId === l.id}
          class:on={listId === l.id}
          onclick={() => onpick(l.id)}
        >
          <span class="dot" style:background={hueColor(l.hue)}></span>{l.name}
        </button>
      {/each}
    </div>
  </div>
{/if}

<style>
  .group {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .lists {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .lists .chip {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: 40px;
  }
  .lists .chip.on {
    background: var(--text);
    color: var(--bg);
    font-weight: 500;
  }
  .lists .chip.on .dot {
    box-shadow: 0 0 0 2px var(--bg);
  }
  .dot {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    flex: none;
  }
</style>
