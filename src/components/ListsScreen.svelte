<script lang="ts">
  import { planner as P } from '../lib/planner.svelte';
  import ListsPanel from './ListsPanel.svelte';
  import ScreenHeader from './ScreenHeader.svelte';

  // Your lists, each with what's to do in it this week and what has no day yet. On a phone this
  // is where tasks with no day yet are; a computer has the same beside Today.
  const loose = $derived(P.someday.length);
</script>

<ScreenHeader small={loose ? `${loose} with no day yet` : 'Your lists'} title="Lists" />
<div class="body">
  <ListsPanel />
</div>

<style>
  .body {
    padding: 8px var(--px) 32px;
  }
</style>
