<script lang="ts">
  import type { List } from '../lib/types';

  // Under the colour swatches once there are lists: whether the task takes its list's colour,
  // and a way back to it after picking its own.
  let { follows, list, onfollow }: { follows: boolean; list: List; onfollow: () => void } = $props();
</script>

{#if follows}
  <p class="cnote">{list.name}'s colour. Pick another to give it its own.</p>
{:else}
  <button type="button" class="btn-plain cnote-btn" onclick={onfollow}>Use {list.name}'s colour</button>
{/if}

<style>
  .cnote {
    margin: 8px 0 0;
    font: 400 13px/1.4 var(--font);
    color: var(--muted);
  }
  .cnote-btn {
    margin-top: 6px;
  }
</style>
